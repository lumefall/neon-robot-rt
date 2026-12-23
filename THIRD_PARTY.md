# 借りた計算式

## AgX の色調整（`src/post.wgsl` の `agx`）

Benjamin Wrensch の [Minimal AgX Implementation](https://iolite-engine.com/blog_posts/minimal_agx_implementation) の行列と多項式を WGSL に書き直し、色の濃さを調整したもの。元の AgX は [Troy Sobotka](https://github.com/sobotka/AgX) の設計。

```text
MIT License

Copyright (c) 2024 Missing Deadlines (Benjamin Wrensch)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 乱数（`src/tracer.wgsl` と `src/post.wgsl` の `pcg`）

M.E. O'Neill の [PCG](https://www.pcg-random.org/) の計算式による。

## かたよりの少ない乱数（`src/tracer.wgsl` の `owen`）

Brent Burley の [Practical Hash-based Owen Scrambling](https://jcgt.org/published/0009/04/01/)（JCGT, 2020）の計算式による。元のハッシュは Samuli Laine と Tero Karras（2011）。

## 面の向きから座標軸を作る式（`src/tracer.wgsl` の `basis`）

Tom Duff ほかの [Building an Orthonormal Basis, Revisited](https://jcgt.org/published/0006/01/01/)（JCGT, 2017）の計算式による。
