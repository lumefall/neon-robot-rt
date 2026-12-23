use std::{collections::VecDeque, error::Error, fs, io::BufWriter, path::{Path, PathBuf}, sync::mpsc, thread, time::Instant};
use wgpu::*;
type Res<T> = Result<T, Box<dyn Error>>;
const NOSHADOW: u32 = 8;
const CAST: u8 = 1;
const PASS: u8 = 2;
fn blocks(b: &[u8]) -> Vec<&[u8]> {
    let (mut v, mut o) = (vec![], 0);
    while o + 4 <= b.len() {
        let n = u32::from_le_bytes(b[o..o + 4].try_into().unwrap()) as usize;
        v.push(&b[o + 4..o + 4 + n]);
        o += 4 + n;
    }
    v
}
fn words(b: &[u8]) -> Vec<u32> { b.chunks_exact(4).map(|c| u32::from_le_bytes(c.try_into().unwrap())).collect() }
fn mul(a: &[f32], b: &[f32]) -> [f32; 12] {
    let mut o = [0f32; 12];
    for r in 0..3 { for c in 0..4 { o[r * 4 + c] = (0..3).map(|k| a[r * 4 + k] as f64 * b[k * 4 + c] as f64).sum::<f64>() as f32 + if c == 3 { a[r * 4 + 3] } else { 0.0 }; } }
    o
}
fn floats(b: &[u8]) -> Vec<f32> { b.chunks_exact(4).map(|c| f32::from_le_bytes(c.try_into().unwrap())).collect() }
fn invert(m: &[f32]) -> [f32; 12] {
    let g = |r: usize, c: usize| m[r * 4 + c] as f64;
    let cof = |r: usize, c: usize| { let (a, b, d, e) = ((r + 1) % 3, (r + 2) % 3, (c + 1) % 3, (c + 2) % 3); g(a, d) * g(b, e) - g(a, e) * g(b, d) };
    let det = g(0, 0) * cof(0, 0) + g(0, 1) * cof(0, 1) + g(0, 2) * cof(0, 2);
    let mut o = [0f32; 12];
    for r in 0..3 {
        let row = [0, 1, 2].map(|c| cof(c, r) / det);
        for c in 0..3 { o[r * 4 + c] = row[c] as f32; }
        o[r * 4 + 3] = -(0..3).map(|c| row[c] * g(c, 3)).sum::<f64>() as f32;
    }
    o
}
const RT_HEAD: &str = r#"
struct Hit { t: f32, u: f32, v: f32, tri: u32, inst: u32 };
@group(0) @binding(12) var<storage, read> geo: array<vec2u>;
@group(0) @binding(13) var<storage, read> need: array<u32>;
fn scene(ro: vec3f, rd: vec3f, tm: f32, anyHit: bool) -> Hit {
  var q: ray_query;
  rayQueryInitialize(&q, tlas, RayDesc(select(1u, 5u, anyHit), select(0xffu, 1u, anyHit), 0.0, max(tm, 1e-6), ro, rd));
  rayQueryProceed(&q);
  let k = rayQueryGetCommittedIntersection(&q);
  if (k.kind == RAY_QUERY_INTERSECTION_NONE) { return Hit(tm, 0.0, 0.0, 0xffffffffu, 0xffffffffu); }
  let g = geo[k.instance_custom_data]; return Hit(k.t, k.barycentrics.x, k.barycentrics.y, g.x + k.primitive_index, g.y);
}
"#;
fn rt_shader(s: &str) -> Res<String> {
    let node = "@group(0) @binding(1) var<storage, read> nodes: array<Node>;";
    let (a, b) = (s.find("struct Hit {").ok_or("Hit がありません")?, s.find("struct Surf {").ok_or("Surf がありません")?);
    if !s.contains(node) || a > b { return Err("tracer.wgsl の形が変わっています".into()); }
    let (top, skip) = ("if (px.x >= F.w || px.y >= min(F.h, F.row1)) { return; }", " if (F.pad1 != 0u && F.sample >= F.pad1 && F.sample >= need[g.y / 8u * ((F.w + 7u) / 8u) + g.x / 8u]) { return; }"); if s.matches(top).count() != 1 { return Err("tracer.wgsl の形が変わっています".into()); }
    Ok(format!("enable wgpu_ray_query;\n{}{}{}", &s[..a].replace(node, "@group(0) @binding(1) var tlas: acceleration_structure;"), RT_HEAD, &s[b..].replace(top, &format!("{top}{skip}"))))
}
struct Gpu { dev: Device, q: Queue }
impl Gpu {
    fn buf(&self, size: u64, usage: BufferUsages) -> Buffer {
        self.dev.create_buffer(&BufferDescriptor { label: None, size: size.max(16).next_multiple_of(16), usage: usage | BufferUsages::COPY_DST, mapped_at_creation: false })
    }
    fn with(&self, data: &[u8], usage: BufferUsages) -> Buffer { let b = self.buf(data.len() as u64, usage); self.q.write_buffer(&b, 0, data); b }
    fn module(&self, code: String) -> ShaderModule {
        let d = ShaderModuleDescriptor { label: None, source: ShaderSource::Wgsl(code.into()) };
        unsafe { self.dev.create_shader_module_trusted(d, ShaderRuntimeChecks::unchecked()) }
    }
    fn layout(&self, vis: ShaderStages, es: &[BindingType]) -> BindGroupLayout {
        let entries: Vec<_> = es.iter().enumerate().map(|(i, ty)| BindGroupLayoutEntry { binding: i as u32, visibility: vis, ty: *ty, count: None }).collect();
        self.dev.create_bind_group_layout(&BindGroupLayoutDescriptor { label: None, entries: &entries })
    }
    fn bind(&self, layout: &BindGroupLayout, rs: &[BindingResource]) -> BindGroup {
        let entries: Vec<_> = rs.iter().enumerate().map(|(i, r)| BindGroupEntry { binding: i as u32, resource: r.clone() }).collect();
        self.dev.create_bind_group(&BindGroupDescriptor { label: None, layout, entries: &entries })
    }
    fn compute(&self, module: &ShaderModule, entry: &str, ls: &[Option<&BindGroupLayout>]) -> ComputePipeline {
        let layout = self.dev.create_pipeline_layout(&PipelineLayoutDescriptor { label: None, bind_group_layouts: ls, immediate_size: 0 });
        self.dev.create_compute_pipeline(&ComputePipelineDescriptor { label: Some(entry), layout: Some(&layout), module, entry_point: Some(entry), compilation_options: Default::default(), cache: None })
    }
    fn tex(&self, w: u32, h: u32) -> TextureView {
        self.dev.create_texture(&TextureDescriptor { label: None, size: Extent3d { width: w, height: h, depth_or_array_layers: 1 }, mip_level_count: 1, sample_count: 1, dimension: TextureDimension::D2, format: TextureFormat::Rgba16Float, usage: TextureUsages::TEXTURE_BINDING | TextureUsages::STORAGE_BINDING | TextureUsages::RENDER_ATTACHMENT, view_formats: &[] }).create_view(&Default::default())
    }
}
fn save(path: &Path, px: &[u8], w: u32, h: u32, raw: bool) -> Res<()> {
    let tmp = path.with_extension("tmp");
    if raw { fs::write(&tmp, px)?; } else {
        let rgb: Vec<u8> = px.chunks_exact(4).flat_map(|p| [p[0], p[1], p[2]]).collect();
        let mut e = png::Encoder::new(BufWriter::with_capacity(1 << 20, fs::File::create(&tmp)?), w, h);
        e.set_color(png::ColorType::Rgb); e.set_depth(png::BitDepth::Eight); e.set_compression(png::Compression::Fast);
        let mut wr = e.write_header()?; wr.write_image_data(&rgb)?; wr.finish()?;
    }
    fs::rename(tmp, path)?; Ok(())
}
fn judge(dir: &Path, got: &std::collections::BTreeMap<u32, Vec<u8>>) -> Res<()> {
    let refs = got.keys().map(|f| Ok((*f, fs::read(dir.join(format!("f{f:04}.raw")))?))).collect::<Res<std::collections::BTreeMap<_, _>>>()?;
    let db = |e: f64| 10.0 * (65025.0 / e.max(1e-9)).log10();
    let rows: Vec<String> = thread::scope(|s| got.iter().map(|(f, a)| { let refs = &refs; s.spawn(move || {
        let (r, next) = (&refs[f], got.get(&(f + 1)).zip(refs.get(&(f + 1)))); let n = a.len() / 4; let (mut se, mut te, mut mv, mut mn, mut big, mut bias, mut same) = (0f64, 0f64, 0f64, 0usize, 0usize, 0f64, 0usize);
        for i in 0..n { let (mut q, mut m, mut k) = (0f64, 0i32, 0i32); for c in i * 4..i * 4 + 3 { let x = a[c] as i32 - r[c] as i32; q += (x * x) as f64; bias += x as f64; m = m.max(x.abs()); if let Some((b, s)) = next { let y = b[c] as i32 - s[c] as i32; te += ((y - x) * (y - x)) as f64; k = k.max((r[c] as i32 - s[c] as i32).abs()); } } se += q; if k > 24 { mv += q; mn += 1; } if m > 24 { big += 1; } if m == 0 { same += 1; } }
        let p = (n * 3) as f64; let mut t = format!("  コマ{f}: 全体 {:.2}dB  差24超 {:.3}%  明るさ {:+.2}  完全一致 {:.1}%", db(se / p), big as f64 / n as f64 * 100.0, bias / p, same as f64 / n as f64 * 100.0);
        if next.is_some() { t += &format!("  動く所 {:.2}dB  ちらつき {:.2}", db(mv / (mn.max(1) * 3) as f64), (te / p).sqrt()); } t
    }) }).collect::<Vec<_>>().into_iter().map(|t| t.join().unwrap()).collect());
    for r in rows { println!("{r}"); } Ok(())
}
fn main() -> Res<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let opt = |k: &str, d: u32| args.iter().find_map(|a| a.strip_prefix(&format!("--{k}="))).map_or(d, |v| v.parse().expect("数字ではありません"));
    let has = |k: &str| args.iter().any(|a| a == &format!("--{k}"));
    let pos: Vec<PathBuf> = args.iter().filter(|a| !a.starts_with("--")).map(PathBuf::from).collect();
    let [data, shaders, out] = &pos[..] else { return Err("neon-rt <データ> <シェーダー> <保存先> [--spp=48] [--from=] [--to=] [--skip=] [--force] [--raw]".into()) };
    let (spp, win, raw, t0) = (opt("spp", 128), opt("window", 2) as usize, has("raw"), Instant::now()); let slots = win * 2 + 1;
    fs::create_dir_all(out)?;
    let name = |f: u32| out.join(format!("f{f:04}.{}", if raw { "raw" } else { "png" }));
    let picks = args.iter().find_map(|a| a.strip_prefix("--f=")).map(|v| v.split(',').map(|x| x.parse().expect("数字ではありません")).collect::<Vec<u32>>());
    let list: Vec<u32> = picks.unwrap_or_else(|| (opt("from", 0)..opt("to", 390)).step_by(opt("skip", 1) as usize).collect()).into_iter().filter(|f| has("force") || !name(*f).exists()).collect();
    let Some(&first) = list.first() else { println!("描くコマはありません"); return Ok(()) };
    let mut id = InstanceDescriptor::new_without_display_handle(); id.backends = Backends::VULKAN; id.flags = InstanceFlags::empty();
    let ad = pollster::block_on(Instance::new(id).request_adapter(&RequestAdapterOptions { power_preference: PowerPreference::HighPerformance, ..Default::default() }))?;
    if !ad.features().contains(Features::EXPERIMENTAL_RAY_QUERY) { return Err(format!("{} は光線命令に対応していません", ad.get_info().name).into()); }
    let (dev, q) = pollster::block_on(ad.request_device(&DeviceDescriptor { label: None, required_features: Features::EXPERIMENTAL_RAY_QUERY, required_limits: ad.limits(), experimental_features: unsafe { ExperimentalFeatures::enabled() }, memory_hints: MemoryHints::Performance, trace: Trace::Off }))?;
    let g = Gpu { dev, q };
    let file = fs::read(data.join("scene.bin"))?; let s = blocks(&file); let info = words(s[0]);
    let (aw, ah, counts) = (info[0], info[1], &info[2..]);
    let (mut tri, mut att, mut geo, mut verts, mut base) = (Vec::with_capacity(s[1].len()), Vec::with_capacity(s[2].len()), Vec::<[u32; 2]>::new(), Vec::<Vec<f32>>::new(), 0usize);
    let mut kinds = vec![];
    for (m, &n) in counts.iter().enumerate() {
        for (pass, mask) in [(false, CAST | PASS), (true, PASS)] {
            let start = tri.len() / 48; let mut v = vec![];
            for i in base..base + n as usize {
                let t = &s[1][i * 48..i * 48 + 48]; let w = words(t); if (w[7] & NOSHADOW != 0) != pass { continue; }
                let f = |k: usize| f32::from_bits(w[k]); let p = [f(0), f(1), f(2)];
                v.extend(p); v.extend([p[0] + f(4), p[1] + f(5), p[2] + f(6)]); v.extend([p[0] + f(8), p[1] + f(9), p[2] + f(10)]);
                tri.extend_from_slice(t); att.extend_from_slice(&s[2][i * 32..i * 32 + 32]);
            }
            if !v.is_empty() { geo.push([start as u32, if m == 0 { u32::MAX } else { m as u32 - 1 }]); verts.push(v); kinds.push((m, mask)); }
        }
        base += n as usize;
    }
    let sizes: Vec<_> = verts.iter().map(|v| BlasTriangleGeometrySizeDescriptor { vertex_format: VertexFormat::Float32x3, vertex_count: v.len() as u32 / 3, index_format: None, index_count: None, flags: AccelerationStructureGeometryFlags::OPAQUE }).collect();
    let fast = AccelerationStructureFlags::PREFER_FAST_TRACE;
    let blas: Vec<Blas> = sizes.iter().map(|z| g.dev.create_blas(&CreateBlasDescriptor { label: None, flags: fast, update_mode: AccelerationStructureUpdateMode::Build }, BlasGeometrySizeDescriptors::Triangles { descriptors: vec![z.clone()] })).collect();
    let vb: Vec<Buffer> = verts.iter().map(|v| g.with(bytemuck::cast_slice(v), BufferUsages::BLAS_INPUT)).collect();
    let entries: Vec<_> = blas.iter().zip(&vb).zip(&sizes).map(|((blas, b), size)| BlasBuildEntry { blas, geometry: BlasGeometries::TriangleGeometries(vec![BlasTriangleGeometry { size, vertex_buffer: b, first_vertex: 0, vertex_stride: 12, index_buffer: None, first_index: None, transform_buffer: None, transform_buffer_offset: None }]) }).collect();
    let mut e = g.dev.create_command_encoder(&Default::default()); e.build_acceleration_structures(&entries, []); g.q.submit([e.finish()]);
    let ro = BufferUsages::STORAGE;
    let at = g.dev.create_texture(&TextureDescriptor { label: None, size: Extent3d { width: aw, height: ah, depth_or_array_layers: 1 }, mip_level_count: 1, sample_count: 1, dimension: TextureDimension::D2, format: TextureFormat::Rgba8UnormSrgb, usage: TextureUsages::TEXTURE_BINDING | TextureUsages::COPY_DST, view_formats: &[] });
    g.q.write_texture(at.as_image_copy(), s[4], TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(aw * 4), rows_per_image: None }, at.size());
    let linear = g.dev.create_sampler(&SamplerDescriptor { mag_filter: FilterMode::Linear, min_filter: FilterMode::Linear, ..Default::default() });
    let file = fs::read(data.join(format!("f{first:04}.bin")))?; let s1 = blocks(&file); let head = words(s1[0]); let fb = words(s1[1]);
    let (w, h, nsub) = (fb[0], fb[1], head[0]); let np = w as u64 * h as u64;
    let st = BufferUsages::STORAGE;
    let bf = |i: usize| g.buf(s1[i].len() as u64, st); let (cams, inst, lights, cdf) = (bf(2), bf(3), bf(4), bf(5));
    let accs: Vec<Buffer> = (0..slots).map(|_| g.buf(np * 80, st)).collect();
    let (a, b, drops) = (g.buf(np * 48, st | BufferUsages::COPY_SRC), g.buf(np * 48, st), g.buf(20000 * 32, st)); let mo: Vec<Buffer> = (0..slots).map(|_| g.buf(16 + 128 + 192 * 16, st)).collect();
    let ob = g.buf(np * 4, st | BufferUsages::COPY_SRC); let frame = g.buf(256 * spp as u64, BufferUsages::UNIFORM); let rain_u = g.with(bytemuck::cast_slice(&[w as f32, h as f32, spp as f32, 1.0]), BufferUsages::UNIFORM);
    let mut tlas: Vec<Tlas> = (0..nsub.min(spp)).map(|_| g.dev.create_tlas(&CreateTlasDescriptor { label: None, max_instances: geo.len() as u32, flags: fast, update_mode: AccelerationStructureUpdateMode::Build })).collect();
    let read = |n: &str| fs::read_to_string(shaders.join(n));
    let (mt, mp, mr, mw) = (g.module(rt_shader(&read("tracer.wgsl")?)?), g.module(read("post.wgsl")?), g.module(read("rain.wgsl")?), g.module(include_str!("temporal.wgsl").into()));
    let sto = |read_only| BindingType::Buffer { ty: BufferBindingType::Storage { read_only }, has_dynamic_offset: false, min_binding_size: None };
    let uni = |has_dynamic_offset| BindingType::Buffer { ty: BufferBindingType::Uniform, has_dynamic_offset, min_binding_size: None };
    let (r, rw, tx, sm) = (sto(true), sto(false), BindingType::Texture { sample_type: TextureSampleType::Float { filterable: true }, view_dimension: TextureViewDimension::D2, multisampled: false }, BindingType::Sampler(SamplerBindingType::Filtering));
    let im = BindingType::StorageTexture { access: StorageTextureAccess::WriteOnly, format: TextureFormat::Rgba16Float, view_dimension: TextureViewDimension::D2 };
    let c = ShaderStages::COMPUTE;
    let lt = g.layout(c, &[uni(true), BindingType::AccelerationStructure { vertex_return: false }, r, r, r, r, r, r, r, rw, tx, sm, r, r]); let la = g.layout(c, &[uni(false), rw, rw]); let ma = g.module(include_str!("adapt.wgsl").into()); let (p_plan, p_level) = (g.compute(&ma, "plan", &[Some(&la)]), g.compute(&ma, "level", &[Some(&la)]));
    let base_n = opt("base", 32); let gain = if spp > base_n { opt("gain", 45) as f32 } else { 0.0 };
    let (tw, th) = (w.div_ceil(8), h.div_ceil(8)); let need = g.buf(tw as u64 * th as u64 * 4, st | BufferUsages::COPY_SRC); let au = g.with(bytemuck::cast_slice(&[f32::from_bits(w), f32::from_bits(h), base_n as f32, spp as f32, gain, 0.05, spp as f32, 0.0]), BufferUsages::UNIFORM);
    let (l0, l1, l2, l3) = (g.layout(c, &[uni(false), r, r, rw]), g.layout(c, &[im]), g.layout(c, &[tx, sm, im, tx]), g.layout(c, &[tx, tx, sm, rw]));
    let lw = g.layout(c, &[r, r, r, rw, rw]); let (p_in, p_ga, p_se) = (g.compute(&mw, "init", &[Some(&lw)]), g.compute(&mw, "gather", &[Some(&lw)]), g.compute(&mw, "settle", &[Some(&lw)])); let p_pr = g.compute(&mw, "probe", &[Some(&lw)]);
    let p_t = g.compute(&mt, "main", &[Some(&lt)]);
    let (p_res, p_at, p_co) = (g.compute(&mp, "resolve", &[Some(&l0)]), g.compute(&mp, "atrous", &[Some(&l0)]), g.compute(&mp, "compose", &[Some(&l0), Some(&l1)]));
    let (p_dn, p_up, p_fi) = (g.compute(&mp, "down", &[Some(&l0), None, Some(&l2)]), g.compute(&mp, "up", &[Some(&l0), None, Some(&l2)]), g.compute(&mp, "finish", &[Some(&l0), None, None, Some(&l3)]));
    let one = BlendComponent { src_factor: BlendFactor::One, dst_factor: BlendFactor::One, operation: BlendOperation::Add }; let keep = BlendComponent { src_factor: BlendFactor::Zero, ..one };
    let p_rain = g.dev.create_render_pipeline(&RenderPipelineDescriptor { label: None, layout: None, vertex: VertexState { module: &mr, entry_point: None, compilation_options: Default::default(), buffers: &[] }, primitive: Default::default(), depth_stencil: None, multisample: Default::default(), fragment: Some(FragmentState { module: &mr, entry_point: None, compilation_options: Default::default(), targets: &[Some(ColorTargetState { format: TextureFormat::Rgba16Float, blend: Some(BlendState { color: one, alpha: keep }), write_mask: ColorWrites::ALL })] }), multiview_mask: None, cache: None });
    let (tb, ab, mb, gb) = (g.with(&tri, ro), g.with(&att, ro), g.with(s[3], ro), g.with(bytemuck::cast_slice(&geo), ro)); let av = at.create_view(&Default::default());
    let (tv, sv) = (BindingResource::TextureView, BindingResource::Sampler(&linear));
    let slot = BindingResource::Buffer(BufferBinding { buffer: &frame, offset: 0, size: std::num::NonZeroU64::new(256) });
    let bt: Vec<Vec<BindGroup>> = accs.iter().map(|acc| tlas.iter().map(|t| g.bind(&lt, &[slot.clone(), t.as_binding(), tb.as_entire_binding(), ab.as_entire_binding(), mb.as_entire_binding(), inst.as_entire_binding(), cams.as_entire_binding(), lights.as_entire_binding(), cdf.as_entire_binding(), acc.as_entire_binding(), tv(&av), sv.clone(), gb.as_entire_binding(), need.as_entire_binding()])).collect()).collect();
    let bad: Vec<BindGroup> = accs.iter().map(|acc| g.bind(&la, &[au.as_entire_binding(), acc.as_entire_binding(), need.as_entire_binding()])).collect();
    let hdr = g.tex(w, h); let half = |i: u32| ((w >> i).max(1), (h >> i).max(1));
    let (dn, up): (Vec<_>, Vec<_>) = (1..=7).map(|i| { let (x, y) = half(i); (g.tex(x, y), g.tex(x, y)) }).unzip();
    let pu: Vec<Buffer> = (0..7).map(|_| g.buf(48, BufferUsages::UNIFORM)).collect();
    let b0 = |acc: &Buffer, u: usize, x: &Buffer, y: &Buffer| g.bind(&l0, &[pu[u].as_entire_binding(), acc.as_entire_binding(), x.as_entire_binding(), y.as_entire_binding()]);
    let b_hdr = g.bind(&l1, &[tv(&hdr)]); let b_co: Vec<BindGroup> = accs.iter().map(|acc| b0(acc, 0, &b, &a)).collect();
    let b_at: Vec<Vec<BindGroup>> = accs.iter().map(|acc| (0..5).map(|i| if i % 2 == 0 { b0(acc, i + 1, &a, &b) } else { b0(acc, i + 1, &b, &a) }).collect()).collect();
    let b_bl = b0(&accs[0], 6, &b, &a); let step = |x, d, f| g.bind(&l2, &[tv(x), sv.clone(), tv(d), tv(f)]);
    let downs: Vec<BindGroup> = (0..7).map(|i| step(if i == 0 { &hdr } else { &dn[i - 1] }, &dn[i], if i == 0 { &dn[6] } else { &hdr })).collect();
    let ups: Vec<BindGroup> = (0..6).rev().map(|i| step(if i == 5 { &dn[6] } else { &up[i + 1] }, &up[i], &dn[i])).collect();
    let b_fi = g.bind(&l3, &[tv(&hdr), tv(&up[0]), sv.clone(), ob.as_entire_binding()]);
    let b_rain: Vec<BindGroup> = accs.iter().map(|acc| g.dev.create_bind_group(&BindGroupDescriptor { label: None, layout: &p_rain.get_bind_group_layout(0), entries: &[rain_u.as_entire_binding(), drops.as_entire_binding(), acc.as_entire_binding(), tv(&dn[3]), sv.clone()].into_iter().enumerate().map(|(i, resource)| BindGroupEntry { binding: i as u32, resource }).collect::<Vec<_>>() })).collect();
    let bw = |t: &Buffer, x: &Buffer, y: &Buffer| g.bind(&lw, &[t.as_entire_binding(), x.as_entire_binding(), y.as_entire_binding(), b.as_entire_binding(), a.as_entire_binding()]);
    g.dev.poll(PollType::wait_indefinitely())?;
    println!("{} / 三角形 {} / 物 {} / 準備 {:.1}秒", ad.get_info().name, base, geo.len(), t0.elapsed().as_secs_f32());
    let against = args.iter().find_map(|a| a.strip_prefix("--against=")).map(PathBuf::from); let kept = std::sync::Arc::new(std::sync::Mutex::new(std::collections::BTreeMap::new()));
    let (tx_png, rx) = mpsc::sync_channel::<(u32, PathBuf, Vec<u8>)>(8); let rx = std::sync::Arc::new(std::sync::Mutex::new(rx));
    let savers: Vec<_> = (0..8).map(|_| { let (rx, kept, ram) = (rx.clone(), kept.clone(), against.is_some()); thread::spawn(move || loop { let m = rx.lock().unwrap().recv(); let Ok((f, p, px)) = m else { break }; if ram { kept.lock().unwrap().insert(f, px); continue; } if let Err(e) = save(&p, &px, w, h, raw) { eprintln!("保存できませんでした: {} {e}", p.display()); std::process::exit(1); } }) }).collect();
    let mut idle: Vec<Buffer> = (0..3).map(|_| g.dev.create_buffer(&BufferDescriptor { label: None, size: np * 4, usage: BufferUsages::MAP_READ | BufferUsages::COPY_DST, mapped_at_creation: false })).collect();
    let mut fly: VecDeque<(u32, Buffer, SubmissionIndex)> = VecDeque::new();
    let (t1, mut last, mut done) = (Instant::now(), Instant::now(), 0);
    let mut land = |fly: &mut VecDeque<(u32, Buffer, SubmissionIndex)>, idle: &mut Vec<Buffer>| -> Res<()> {
        let (f, b, i) = fly.pop_front().unwrap(); g.dev.poll(PollType::Wait { submission_index: Some(i), timeout: None })?;
        let px = b.get_mapped_range(..)?.to_vec(); b.unmap(); idle.push(b); tx_png.send((f, name(f), px))?; done += 1;
        if last.elapsed().as_secs() >= 10 || done == list.len() { last = Instant::now(); let s = t1.elapsed().as_secs_f32() / done as f32; println!("{done}/{} コマ目 {f}  1コマ {s:.2}秒  残り約 {:.1}分", list.len(), s * (list.len() - done) as f32 / 60.0); }
        Ok(())
    };
    let mut trace = |file: &[u8], n: usize| {
        let s = blocks(file); let head = words(s[0]); let mut fu = words(s[1]); let ni = head[1] as usize;
        for (b, i) in [(&cams, 2), (&inst, 3), (&lights, 4), (&cdf, 5)] { g.q.write_buffer(b, 0, s[i]); }
        fu[3] = nsub.min(spp); fu[12] = 0; fu[13] = h; fu[15] = if gain > 0.0 { base_n } else { 0 }; let mut us = vec![0u8; 256 * spp as usize];
        for k in 0..spp { fu[2] = k; us[256 * k as usize..][..fu.len() * 4].copy_from_slice(bytemuck::cast_slice(&fu)); }
        g.q.write_buffer(&frame, 0, &us);
        let im = floats(s[3]);
        for (t, tl) in tlas.iter_mut().enumerate() {
            for (i, &(m, mask)) in kinds.iter().enumerate() {
                let x = if m == 0 { [1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1., 0.] } else { invert(&im[(t * ni + m - 1) * 20..][..12]) };
                tl[i] = Some(TlasInstance::new(&blas[i], x, i as u32, mask));
            }
        }
        let mut e = g.dev.create_command_encoder(&Default::default()); e.build_acceleration_structures([], &tlas); g.q.submit([e.finish()]);
        for k0 in (0..spp).step_by(4) {
            let mut e = g.dev.create_command_encoder(&Default::default());
            if gain > 0.0 && k0 == base_n { let mut p = e.begin_compute_pass(&Default::default()); p.set_pipeline(&p_plan); p.set_bind_group(0, &bad[n], &[]); p.dispatch_workgroups(tw, th, 1); }
            { let mut p = e.begin_compute_pass(&Default::default()); p.set_pipeline(&p_t); for k in k0..(k0 + 4).min(spp) { p.set_bind_group(0, &bt[n][k as usize % bt[n].len()], &[k * 256]); p.dispatch_workgroups(w.div_ceil(8), h.div_ceil(8), 1); } }
            if gain > 0.0 && k0 + 4 >= spp { let mut p = e.begin_compute_pass(&Default::default()); p.set_pipeline(&p_level); p.set_bind_group(0, &bad[n], &[]); p.dispatch_workgroups(tw, th, 1); }
            g.q.submit([e.finish()]);
        }
    };
    let load = |f: u32| fs::read(data.join(format!("f{f:04}.bin"))); let shot = |b: &[u8]| words(blocks(b)[0])[5];
    let mut held: Vec<Option<(u32, Vec<u8>)>> = (0..slots).map(|_| None).collect();
    for &f in &list {
        if idle.is_empty() { land(&mut fly, &mut idle)?; }
        let near = f.saturating_sub(win as u32)..=f + win as u32; let me = load(f)?; let mut around = vec![];
        for m in near.clone() {
            if let Some(n) = held.iter().position(|x| x.as_ref().is_some_and(|x| x.0 == m)) { if shot(&held[n].as_ref().unwrap().1) == shot(&me) { around.push((m, n)); } continue; }
            let Ok(file) = load(m) else { continue }; if shot(&file) != shot(&me) { continue; }
            let n = held.iter().position(|x| x.as_ref().is_none_or(|x| !near.contains(&x.0))).unwrap(); trace(&file, n); held[n] = Some((m, file)); around.push((m, n));
        }
        let n = around.iter().find(|x| x.0 == f).unwrap().1; let s = blocks(&me); let head = words(s[0]); let (ni, seed) = (head[1] as usize, words(s[1])[4]); g.q.write_buffer(&drops, 0, s[6]);
        let set = |i: usize, step: i32, a: f32| g.q.write_buffer(&pu[i], 0, bytemuck::cast_slice(&[w, h, (spp as f32).to_bits(), step as u32, seed, 1.25f32.to_bits(), 1.4f32.to_bits(), 1f32.to_bits(), 0, a.to_bits(), 0.10f32.to_bits(), 1f32.to_bits()]));
        set(0, 1, 0.0); for i in 0..5 { set(i + 1, 1 << i, 0.0); } set(6, 1, 0.62);
        let mid = nsub as usize / 2; let pose = |s: &[&[u8]]| (floats(&s[2][mid * 96..][..64]), floats(&s[3][mid * ni * 80..][..ni * 80])); let (c0, i0) = pose(&s); let mut bws = vec![];
        for (k, &(m, o)) in around.iter().filter(|x| x.0 != f).enumerate() {
            let _ = m; let (c1, i1) = pose(&blocks(&held[o].as_ref().unwrap().1)); let mut v = vec![f32::from_bits(w), f32::from_bits(h), spp as f32, 0.0]; v.extend(&c0); v.extend(&c1);
            v.extend([1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1., 0.]); for p in 0..ni { v.extend(mul(&invert(&i1[p * 20..][..12]), &i0[p * 20..][..12])); }
            g.q.write_buffer(&mo[k], 0, bytemuck::cast_slice(&v)); bws.push(bw(&mo[k], &accs[n], &accs[o]));
        }
        if bws.is_empty() { let v = [f32::from_bits(w), f32::from_bits(h), spp as f32, 0.0]; g.q.write_buffer(&mo[0], 0, bytemuck::cast_slice(&v)); bws.push(bw(&mo[0], &accs[n], &accs[n])); }
        let alone = around.len() == 1;
        if let Some(d) = args.iter().find_map(|a| a.strip_prefix("--probe=")) {
            let to = (f as i64 + d.parse::<i64>()?) as u32; let k = around.iter().filter(|x| x.0 != f).position(|x| x.0 == to).ok_or("--window の外か、別のカットです")?;
            let rb = g.dev.create_buffer(&BufferDescriptor { label: None, size: np * 48, usage: BufferUsages::MAP_READ | BufferUsages::COPY_DST, mapped_at_creation: false }); let mut e = g.dev.create_command_encoder(&Default::default());
            { let mut p = e.begin_compute_pass(&Default::default()); p.set_pipeline(&p_pr); p.set_bind_group(0, &bws[k], &[]); p.dispatch_workgroups(w.div_ceil(8), h.div_ceil(8), 1); }
            e.copy_buffer_to_buffer(&a, 0, &rb, 0, np * 48); g.q.submit([e.finish()]); rb.map_async(MapMode::Read, .., |r| r.expect("読み戻せません")); g.dev.poll(PollType::wait_indefinitely())?;
            fs::write(out.join(format!("f{f:04}_{d}.probe")), &rb.get_mapped_range(..)?)?; println!("コマ {f} → {to} の対応を書き出しました"); continue;
        }
        let mut e = g.dev.create_command_encoder(&Default::default());
        let go = |p: &mut ComputePass, pl: &ComputePipeline, gs: &[(u32, &BindGroup)], (x, y): (u32, u32)| { p.set_pipeline(pl); for (i, b) in gs { p.set_bind_group(*i, *b, &[]); } p.dispatch_workgroups(x.div_ceil(8), y.div_ceil(8), 1); };
        { let mut p = e.begin_compute_pass(&Default::default()); if alone { go(&mut p, &p_res, &[(0, &b_co[n])], (w, h)); } else { go(&mut p, &p_in, &[(0, &bws[0])], (w, h)); for b in &bws { go(&mut p, &p_ga, &[(0, b)], (w, h)); } go(&mut p, &p_se, &[(0, &bws[0])], (w, h)); } for b in &b_at[n] { go(&mut p, &p_at, &[(0, b)], (w, h)); } go(&mut p, &p_co, &[(0, &b_co[n]), (1, &b_hdr)], (w, h)); for (i, b) in downs.iter().enumerate() { go(&mut p, &p_dn, &[(0, &b_bl), (2, b)], half(i as u32 + 1)); } }
        { let mut p = e.begin_render_pass(&RenderPassDescriptor { label: None, color_attachments: &[Some(RenderPassColorAttachment { view: &hdr, depth_slice: None, resolve_target: None, ops: Operations { load: LoadOp::Load, store: StoreOp::Store } })], depth_stencil_attachment: None, timestamp_writes: None, occlusion_query_set: None, multiview_mask: None }); p.set_pipeline(&p_rain); p.set_bind_group(0, &b_rain[n], &[]); p.draw(0..6, 0..head[4]); }
        { let mut p = e.begin_compute_pass(&Default::default()); for (i, b) in ups.iter().enumerate() { go(&mut p, &p_up, &[(0, &b_bl), (2, b)], half(6 - i as u32)); } go(&mut p, &p_fi, &[(0, &b_co[n]), (3, &b_fi)], (w, h)); }
        let rb = idle.pop().unwrap(); e.copy_buffer_to_buffer(&ob, 0, &rb, 0, np * 4);
        let i = g.q.submit([e.finish()]); rb.map_async(MapMode::Read, .., |r| r.expect("読み戻せません")); fly.push_back((f, rb, i));
    }
    while !fly.is_empty() { land(&mut fly, &mut idle)?; }
    let s = t1.elapsed().as_secs_f32(); drop(land); drop(tx_png); for t in savers { t.join().map_err(|_| "保存に失敗")?; }
    println!("{} コマ {s:.1}秒（1コマ {:.2}秒）。保存まで {:.1}秒", list.len(), s / list.len() as f32, t0.elapsed().as_secs_f32());
    if let Some(d) = against { judge(&d, &kept.lock().unwrap())?; }
    Ok(())
}
