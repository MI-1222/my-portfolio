# Archify の図の原本の控え

このディレクトリの `*.candidate.json` は、記事に載せる Archify の図の原本 (入力の JSON) の控えである。

- サイトのビルドからは参照されない。どのモジュールも import していない
- 記事が表示する図は、この JSON から生成した `public/diagrams/<記事>/<図>.html` である。記事は `ArchifyDiagram` で、その HTML を iframe で読み込む
- 原本は `.archify/<種類>-<記事>-<図>/candidate.json` にあるが、git では管理していない。リポジトリに残る原本の写しは、ここの控えだけである
- 図を直すときは原本の JSON を直して HTML を再生成する。控えは生成の手順でここへ自動的に複製されるため、手で複製しない。控えだけを直しても、図は変わらない

| 控え                                               | 生成した図                                               |
| :------------------------------------------------- | :------------------------------------------------------- |
| `sokuto/architecture-wasm-boundary.candidate.json` | `public/diagrams/sokuto/architecture-wasm-boundary.html` |
| `sokuto/composite-routing-and-dag.candidate.json`  | `public/diagrams/sokuto/composite-routing-and-dag.html`  |
| `sokuto/cascade-architecture.candidate.json`       | `public/diagrams/sokuto/cascade-architecture.html`       |
| `sokuto/coarse-to-fine.candidate.json`             | `public/diagrams/sokuto/coarse-to-fine.html`             |
| `sokuto/state-l3-cache.candidate.json`             | `public/diagrams/sokuto/state-l3-cache.html`             |
| `fidelogic-vault/trust-layers.candidate.json`      | `public/diagrams/fidelogic-vault/trust-layers.html`      |
