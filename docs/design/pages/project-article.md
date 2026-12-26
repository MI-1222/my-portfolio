# 制作物の記事 (`/projects/<slug>/`)

## 概要

- **目的**: なぜ作り、何を判断し、どこで失敗したかを読んでもらい、GitHub か Playground で確かめてもらう
- **最初に見せるもの**: 題 (`Article_Title`) と、作った理由と判断の要点 (`Article_Lead`)。準備中のページでは、記事がまだ無いこと (`Article_Notice`)
- **主な操作**: 本文を読み進める。準備中のページでは、次の行き先を選ぶ
- **実装の入口**: `src/pages/projects/[...slug].astro`。中身は `src/components/projects/` の部品、記事は `src/content/projects/` の MDX、本文の書式は `src/styles/global.css`。分類、タグ、指標など、トップと共通の情報は `src/data/projects.ts`

## 状態

| ID                       | 名前         | 条件                                                                          |
| :----------------------- | :----------- | :---------------------------------------------------------------------------- |
| `Article_StatePublished` | 記事を公開中 | 記事の MDX がある制作物 (`sokuto`、`fidelogic-vault`)                         |
| `Article_StateWip`       | 準備中       | 記事のページを指定していて、MDX がまだ無い制作物 (`lean4-skills`、`patto-md`) |

どちらになるかはビルドのときに決まり、開いている間に切り替わることはない。

```mermaid
%%{init: {"flowchart": {"curve": "linear", "nodeSpacing": 80}}}%%
flowchart LR
  Top["トップの一覧"]
  Article_StatePublished["記事を公開中"]
  Article_StateWip["準備中"]
  Playground["Playground"]

  Top ==>|"看板のカードを押す"| Article_StatePublished
  Top ==>|"準備中の行を押す"| Article_StateWip
  Article_StateWip ==>|"公開中の記事を押す"| Article_StatePublished
  Article_StatePublished ==>|"前後の記事を押す"| Article_StatePublished
  Article_StatePublished ==>|"Playground を押す"| Playground
  Article_StateWip ==>|"一覧へ戻るリンクを押す"| Top
```

### 出し分け

| 条件                               | 出すもの                                                               | 主な操作への影響                       |
| :--------------------------------- | :--------------------------------------------------------------------- | :------------------------------------- |
| ブラウザで動かせるページがある     | 冒頭と末尾の `Playground`                                              | 読む前にも、読み終えた後にも試せる     |
| 記事に要点を書いてある             | 題と本文の間の要点の枠                                                 | 本文を読み切らなくても判断が伝わる     |
| ターミナルのコマンドを指定してある | 冒頭の `Run:` のボタン                                                 | 主な操作は変わらない                   |
| 指標がある                         | 題の下の数値の枠                                                       | 主な操作は変わらない                   |
| 前後に公開した記事がある           | 末尾の記事へのリンク。無い側は空ける                                   | ほかの記事へ続けて進める               |
| 準備中                             | 準備中の案内と、公開中の記事の一覧。目次、本文、末尾の行き先は出さない | 読むことから、行き先を選ぶことに変わる |

## 共通部分

| ID                | 設計書                                           | この画面での役割                                                           |
| :---------------- | :----------------------------------------------- | :------------------------------------------------------------------------- |
| `Shared_Header`   | [ヘッダー](../shared/header.md)                  | 長い本文のどこからでも、ほかの画面へ移れる                                 |
| `Shared_Footer`   | [フッター](../shared/footer.md)                  | 末尾の行き先を選ばなかった人に、経歴と先頭への道を残す                     |
| `Shared_Palette`  | [コマンドパレット](../shared/command-palette.md) | ほかの制作物を名前で探す近道                                               |
| `Shared_Terminal` | [ターミナル](../shared/terminal.md)              | 冒頭の `Run:` と、本文の中の再現のボタンから、コマンドを入力した状態で開く |
| `Shared_Archify`  | [Archify の図](../shared/archify-diagram.md)     | 全体の構造を、章の説明の前か途中で見せる                                   |
| `Shared_Mermaid`  | [Mermaid の図](../shared/mermaid-diagram.md)     | 分岐や計画の流れを、本文の途中で補う                                       |

## 状態: 記事を公開中

### 優先度

| 順位 | ID                  | 要素                                           | 見せる目的                             | 目立ち方 | 最初の画面          | 根拠                             |
| :--- | :------------------ | :--------------------------------------------- | :------------------------------------- | :------- | :------------------ | :------------------------------- |
| 1    | `Article_Title`     | 題と副題                                       | 何についての記事かを伝える             | 強       | 全部 / 全部         | 文字 48px、太字                  |
| 2    | `Article_Lead`      | 作った理由、主な判断、現状の3行                | 読み切らない人にも判断を伝える         | 弱       | 全部 / 外           | 文字 14px、有彩色 0px²           |
| 3    | `Article_Body`      | 本文。見出し、文章、表、数式、コード、注意の枠 | 経緯と失敗を読んでもらう               | 強       | 一部 / 外           | 文字 24px、太字、有彩色 6,256px² |
| 4    | `Article_End`       | 末尾の `View on GitHub` と `Playground`        | 読み終えた人に、自分で確かめてもらう   | 弱       | 外 / 外             | 文字 12px、有彩色 114px²         |
| 5    | `Article_Toc`       | 目次。広い画面では読んだ割合も出す             | 読みたい章を選んでもらう               | 中       | 一部 / 出さない     | 有彩色 503px²。ライトでは弱      |
| 6    | `Article_Links`     | 冒頭の `View on GitHub` と `Playground`        | 読むより先に試したい人を通す           | 弱       | 全部 / 一部         | 文字 12px、有彩色 114px²         |
| 7    | `Article_Tabs`      | 本文の中のタブ                                 | 同じ種類の内容を、場所を取らずに見せる | 中       | 外 / 外             | 有彩色 934px²、枠 3:1            |
| 8    | `Article_Runner`    | 本文の中の、ターミナルで再現するボタン         | 記録した出力を見せる                   | 弱       | 外 / 外             | 文字 12px、有彩色 85px²          |
| 9    | `Article_Metrics`   | 数値の枠                                       | 規模と到達点を示す                     | 強       | 全部 / 全部         | 文字 20px、太字。390px では中    |
| 10   | `Article_PrevNext`  | 前後に公開した記事                             | 続けて読んでもらう                     | 弱       | 外 / 外             | 文字 12px、有彩色 0px²           |
| 11   | `Article_Run`       | 冒頭の `Run:`                                  | ターミナルがあることを伝える           | 弱       | 全部 / 外           | 文字 12px、有彩色 328px²         |
| 12   | `Article_Meta`      | 分類、状態、版、更新日、タグ                   | 前提と新しさを補う                     | 弱       | 全部 / 全部         | 文字 12px、有彩色 406px²         |
| 13   | `Article_Back`      | 冒頭と末尾の、一覧へ戻るリンク                 | 元の一覧に戻れるようにする             | 弱       | 一部 / 一部         | 文字 12px、有彩色 0px²           |
| 14   | `Article_BackToTop` | 狭い画面の右下に固定した `↑`                   | 冒頭の目次に戻れるようにする           | 中       | 出さない / 出さない | 枠 3.3:1。1画面ぶん送った後      |

#### 避けられない目立ち

なし。外部サービスの部品や、表示が義務のものを置いていない。`Article_Metrics` の目立ち方は変えられるため、「未対応」に書く。

### 全体の流れ

幅 1024px 以上では、目次が本文の右に並び、スクロールしても残る。

```mermaid
%%{init: {"flowchart": {"curve": "linear", "nodeSpacing": 80}}}%%
flowchart TD
  Start(["画面を開く"])
  Shared_Header["共通: ヘッダー"]
  Article_Title["題と副題"]
  Article_Metrics["数値の枠"]
  Article_Lead["要点の枠"]
  Article_Links["冒頭の行き先"]
  Article_Body["本文"]
  Article_Toc["右の目次"]
  Article_End["末尾の行き先"]
  Article_PrevNext["前後の記事"]
  Playground["Playground"]
  subgraph Independent["独立（流れの中では見られない）"]
    Article_Meta["分類、版、タグ"]
    Shared_Footer["共通: フッター"]
  end

  Start -->|"初めて見る:<br/>題の大きさに引かれる"| Article_Title
  Start -.->|"別の画面が目的:<br/>上端を見る"| Shared_Header
  Article_Title -.->|"数字が気になる:<br/>大きさに引かれる"| Article_Metrics
  Article_Metrics -->|"意味を知りたい:<br/>要点に移る"| Article_Lead
  Article_Title -->|"作った理由を知りたい:<br/>要点に移る"| Article_Lead
  Article_Title -.->|"先に試したい:<br/>押せそうな見た目に引かれる"| Article_Links
  Article_Lead -->|"経緯も知りたい:<br/>下へ読み進める"| Article_Body
  Article_Body -.->|"残りが気になる:<br/>固定された目次を見る"| Article_Toc
  Article_Toc -->|"章を選び終える:<br/>本文に戻る"| Article_Body
  Article_Body -->|"読み終える:<br/>すぐ下を見る"| Article_End
  Article_End -.->|"ほかも読みたい:<br/>すぐ下を見る"| Article_PrevNext
  Article_Links ==>|"Playground を押す"| Playground
  Article_End ==>|"Playground を押す"| Playground

  classDef primary fill:#dbe7f7,stroke:#3f6aa8,stroke-width:3px,color:#1b2430
  classDef shared fill:#f4f4f2,stroke:#9a9a96,stroke-dasharray:4 3,color:#4a4a48
  class Article_Title primary
  class Shared_Header,Shared_Footer shared
```

幅 1024px 未満では、目次は本文の前に折りたたんであり、読み進めると画面の外に出る。

```mermaid
%%{init: {"flowchart": {"curve": "linear", "nodeSpacing": 80}}}%%
flowchart TD
  Start(["画面を開く"])
  Article_Title["題と副題"]
  Article_Metrics["数値の枠"]
  Article_Lead["要点の枠"]
  Article_Toc["折りたたんだ目次"]
  Article_Body["本文"]
  Article_BackToTop["先頭へ戻るボタン"]
  Article_End["末尾の行き先"]
  Article_PrevNext["前後の記事"]
  Playground["Playground"]
  subgraph Independent["独立（流れの中では見られない）"]
    Article_Run["Run のボタン"]
    Article_Back["一覧へ戻るリンク"]
  end

  Start -->|"初めて見る:<br/>題の大きさに引かれる"| Article_Title
  Article_Title -->|"続きを見る:<br/>下へ読み進める"| Article_Metrics
  Article_Metrics -->|"作った理由を知りたい:<br/>下へ読み進める"| Article_Lead
  Article_Lead -.->|"全体の長さを知りたい:<br/>すぐ下を見る"| Article_Toc
  Article_Lead -->|"経緯も知りたい:<br/>下へ読み進める"| Article_Body
  Article_Toc -->|"章を選ぶ:<br/>本文に移る"| Article_Body
  Article_Body -.->|"別の章を探す:<br/>固定されたボタンを見る"| Article_BackToTop
  Article_BackToTop -->|"先頭に着く:<br/>目次に戻る"| Article_Toc
  Article_Body -->|"読み終える:<br/>すぐ下を見る"| Article_End
  Article_End -.->|"ほかも読みたい:<br/>すぐ下を見る"| Article_PrevNext
  Article_End ==>|"Playground を押す"| Playground

  classDef primary fill:#dbe7f7,stroke:#3f6aa8,stroke-width:3px,color:#1b2430
  class Article_Title primary
```

本文の中では、文章を主にし、図と部品は寄り道として扱う。

```mermaid
%%{init: {"flowchart": {"curve": "linear", "nodeSpacing": 80}}}%%
flowchart TD
  Article_Body["本文の文章"]
  Shared_Archify["共通: Archify の図"]
  Shared_Mermaid["共通: Mermaid の図"]
  Article_Tabs["タブ"]
  Article_Runner["再現のボタン"]
  Shared_Terminal["共通: ターミナル"]

  Article_Body -->|"構造を思い描けない:<br/>図の大きさに引かれる"| Shared_Archify
  Shared_Archify -->|"位置が分かる:<br/>文章に戻る"| Article_Body
  Article_Body -.->|"分岐を確かめたい:<br/>すぐ下を見る"| Shared_Mermaid
  Shared_Mermaid -->|"流れが分かる:<br/>文章に戻る"| Article_Body
  Article_Body -->|"具体例を見たい:<br/>押せそうな見た目に引かれる"| Article_Tabs
  Article_Tabs -->|"違いが分かる:<br/>下へ読み進める"| Article_Body
  Article_Body -.->|"出力を見たい:<br/>押せそうな見た目に引かれる"| Article_Runner
  Article_Runner ==>|"ボタンを押す"| Shared_Terminal
  Shared_Terminal ==>|"閉じる"| Article_Runner

  classDef primary fill:#dbe7f7,stroke:#3f6aa8,stroke-width:3px,color:#1b2430
  classDef shared fill:#f4f4f2,stroke:#9a9a96,stroke-dasharray:4 3,color:#4a4a48
  class Article_Body primary
  class Shared_Archify,Shared_Mermaid,Shared_Terminal shared
```

### 重要な領域

- **題と要点 (`Article_Title`、`Article_Lead`)**: 要点は「なぜ作ったか」「主な判断」「現状」の3行に絞る。現状には、できていないことも書く
- **冒頭の行き先 (`Article_Links`、`Article_Run`)**: `Playground` だけに色を付け、`View on GitHub` は枠だけにする。`Article_Run` はターミナルを開くボタンで、別のページへは移らない
- **本文 (`Article_Body`)**: 長い仕様の一覧は載せず、リポジトリの文書へリンクする。注意の枠は、読み飛ばすと誤解する所だけに置く。幅に収まらない表、数式、コードは、それぞれの枠の中で横に動かし、ページは横に動かさない
- **目次 (`Article_Toc`)**: 広い画面では、読んでいる章に印を付けて読み上げにも伝え、読んだ割合を添える。狭い画面では件数だけを見せて閉じておき、項目を選ぶと閉じて、その見出しを見せる
- **タブ (`Article_Tabs`)**: 開いたときは先に説明したい方を選んでおき、強調は選んだタブだけに付ける。切り替えると同じ場所の中身だけが入れ替わる。高さは中身に合わせて変わるため、下の文章の位置も動く
- **再現のボタン (`Article_Runner`)**: 実際に動かすのではなく、記録した出力を出す。そのことを、押す前に読めるようボタンのすぐ下に書く
- **先頭へ戻るボタン (`Article_BackToTop`)**: 1画面分より先へ進んだときだけ出す。本文の右下に重なるため、大きさは 44px にとどめる
- **末尾 (`Article_End`、`Article_PrevNext`、`Article_Back`)**: 確かめる、ほかの記事を読む、一覧に戻る、の順に並べる

### 画面幅による違い

| ID                  | 広い画面                         | 狭い画面                           | 視線と操作の変化                         | 読む順と Tab の順                                                                        |
| :------------------ | :------------------------------- | :--------------------------------- | :--------------------------------------- | :--------------------------------------------------------------------------------------- |
| `Article_Toc`       | 本文の右に固定する (1024px 以上) | 本文の前に折りたたむ               | 狭い画面では、別の章へ移る前に先頭へ戻る | 広い画面では、目に入るのは本文の横だが、Tab では末尾のリンクの後になる。狭い画面では同じ |
| `Article_BackToTop` | 出さない (1024px 以上)           | 右下に固定する                     | 狭い画面だけ、本文に重なるものが増える   | 目に入るのは本文の途中だが、Tab では最後になる                                           |
| `Article_Metrics`   | 4列 (640px 以上)                 | 2列                                | 狭い画面では2段になり、要点が下がる      | 同じ                                                                                     |
| `Article_Lead`      | 見出しの右に文 (640px 以上)      | 見出しの下に文                     | 狭い画面では、最初の画面に入らない       | 同じ                                                                                     |
| `Article_Run`       | 行き先の右端                     | 行き先の下の行                     | 狭い画面では、行き先と並ぶボタンに見える | 同じ                                                                                     |
| `Article_Runner`    | ラベルの右に説明 (640px 以上)    | ラベルだけ。説明は読み上げ用に残す | 狭い画面では、ラベルだけで内容を判断する | 同じ                                                                                     |
| `Article_PrevNext`  | 前後を左右に置く (640px 以上)    | 縦に積む                           | 左右の位置で前後を区別できなくなる       | 同じ                                                                                     |

### 仮説

| 流れ                                | 種類 | 仮説                                                       | もとにした傾向 | 外れると見直すもの                         |
| :---------------------------------- | :--- | :--------------------------------------------------------- | :------------- | :----------------------------------------- |
| `Article_Title` → `Article_Lead`    | 狙い | 題に関心を持った人は、本文より先に要点を読む               | 次の作業       | 要点の位置と行数                           |
| `Article_Title` → `Article_Metrics` | 予想 | 要点より先に数字を見て、意味が分からないまま離れる人がいる | 大きさ         | 指標の位置、数、言葉                       |
| `Article_Body` → `Article_Toc`      | 狙い | 全部は読まない人が、目次で章を選ぶ                         | 固定           | 目次の見出しの数と、狭い画面での戻り方     |
| `Article_Body` → `Article_End`      | 狙い | 読み終えた人は、自分で確かめたくなる                       | 近さ           | 末尾の行き先の並びと、本文の途中に置く導線 |

## 状態: 準備中

### 優先度

| 順位 | ID                  | 要素                                  | 見せる目的                                   | 目立ち方 | 最初の画面  | 根拠                          |
| :--- | :------------------ | :------------------------------------ | :------------------------------------------- | :------- | :---------- | :---------------------------- |
| 1    | `Article_Notice`    | 記事が準備中であるという案内          | 期待した記事が無いことを、すぐに伝える       | 強       | 一部 / 一部 | 文字 24px、太字、続く動き     |
| 2    | `Article_Title`     | 題と副題                              | 目的の制作物のページかを確かめてもらう       | 強       | 全部 / 全部 | 文字 48px、太字               |
| 3    | `Article_Summary`   | 制作物の要約と、設計の要点の1文       | 記事の代わりに、何を作ったかを伝える         | 弱       | 一部 / 外   | 文字 16px、有彩色 231px²      |
| 4    | `Article_WipLinks`  | GitHub へのボタンと、一覧へ戻るボタン | 記事が無くても、中身を確かめられるようにする | 強       | 一部 / 一部 | 塗り 16.2:1                   |
| 5    | `Article_Published` | 公開中の記事の一覧                    | 読める記事へ進んでもらう                     | 中       | 外 / 外     | 文字 16px、太さ 700           |
| 6    | `Article_Metrics`   | 数値の枠                              | 規模を示す                                   | 強       | 全部 / 全部 | 文字 20px、太字。390px では中 |
| 7    | `Article_Meta`      | 分類、状態、`DRAFT (WIP)`、タグ       | 前提を補う                                   | 弱       | 全部 / 全部 | 文字 12px、有彩色 169px²      |

#### 避けられない目立ち

なし。外部サービスの部品や、表示が義務のものを置いていない。

### 全体の流れ

```mermaid
%%{init: {"flowchart": {"curve": "linear", "nodeSpacing": 80}}}%%
flowchart TD
  Start(["画面を開く"])
  Shared_Header["共通: ヘッダー"]
  Article_Title["題と副題"]
  Article_Notice["準備中の案内"]
  Article_Summary["制作物の要約"]
  Article_WipLinks["GitHub と一覧へのボタン"]
  Article_Published["公開中の記事"]
  GitHub["GitHub のリポジトリ"]
  Article_StatePublished["公開中の記事のページ"]
  subgraph Independent["独立（流れの中では見られない）"]
    Article_Metrics["数値の枠"]
    Article_Meta["分類とタグ"]
    Shared_Footer["共通: フッター"]
  end

  Start -->|"記事を探す:<br/>題の大きさに引かれる"| Article_Title
  Start -.->|"別の画面が目的:<br/>上端を見る"| Shared_Header
  Article_Title -->|"制作物は合っている:<br/>案内に移る"| Article_Notice
  Article_Notice -->|"記事が無いと分かる:<br/>すぐ下を見る"| Article_Summary
  Article_Summary -->|"中身を見たい:<br/>押せそうな見た目に引かれる"| Article_WipLinks
  Article_Notice -.->|"読める記事を探す:<br/>下へ読み進める"| Article_Published
  Article_WipLinks -->|"GitHub は見ない:<br/>下へ読み進める"| Article_Published
  Article_WipLinks ==>|"GitHub を押す"| GitHub
  Article_Published ==>|"記事を押す"| Article_StatePublished

  classDef primary fill:#dbe7f7,stroke:#3f6aa8,stroke-width:3px,color:#1b2430
  classDef shared fill:#f4f4f2,stroke:#9a9a96,stroke-dasharray:4 3,color:#4a4a48
  class Article_Notice primary
  class Shared_Header,Shared_Footer shared
```

### 重要な領域

- **準備中の案内 (`Article_Notice`)**: 記事が無いことを、題のすぐ下で伝える。文章での案内は1回だけにする。`DOSSIER_STATUS` などの端末風のラベルは、同じことの繰り返しになるが、意匠として残す。公開の時期は書かない
- **要約 (`Article_Summary`)**: 制作物の一覧にある副題より詳しく書き、このページを開いた意味を残す
- **行き先 (`Article_WipLinks`、`Article_Published`)**: GitHub、一覧、公開中の記事の3種類にとどめる。同じ行き先を2回置かない

### 画面幅による違い

| ID                  | 広い画面         | 狭い画面      | 視線と操作の変化                          | 読む順と Tab の順 |
| :------------------ | :--------------- | :------------ | :---------------------------------------- | :---------------- |
| `Article_Published` | 2列 (640px 以上) | 1列           | 狭い画面では、2件目がスクロールの先になる | 同じ              |
| `Article_WipLinks`  | 1行              | 2行に折り返す | 一覧へ戻るボタンが次の行に下がる          | 同じ              |
| `Article_Metrics`   | 4列 (640px 以上) | 2列           | 狭い画面では2段になり、案内が下がる       | 同じ              |

### 仮説

| 流れ                                   | 種類 | 仮説                                       | もとにした傾向   | 外れると見直すもの                            |
| :------------------------------------- | :--- | :----------------------------------------- | :--------------- | :-------------------------------------------- |
| `Article_Title` → `Article_Notice`     | 狙い | 題を確かめた人は、次に記事が無いことを知る | 次の作業         | 案内の位置と、数値の枠を残すか                |
| `Article_Summary` → `Article_WipLinks` | 狙い | 関心の残った人は、GitHub でコードを見る    | 押せそうな見た目 | GitHub と公開中の記事の、どちらを強く見せるか |

## 操作

| 操作                                                        | 受け付けない条件                   | 結果                                                                      | 次に見せるもの           | フォーカス                                                             |
| :---------------------------------------------------------- | :--------------------------------- | :------------------------------------------------------------------------ | :----------------------- | :--------------------------------------------------------------------- |
| `Playground` を押す                                         | なし                               | ページを読み込み直して Playground を開く                                  | Playground の冒頭        | 新しいページの先頭                                                     |
| `View on GitHub` を押す                                     | なし                               | GitHub を新しいタブで開く                                                 | リポジトリ               | 元のタブではボタンに残る                                               |
| `Run:` か再現のボタンを押す (Enter も同じ)                  | なし                               | ターミナルを開き、コマンドを実行する                                      | コマンドの出力           | マウスの端末は入力欄、タッチ端末はモーダル。閉じると押したボタンに戻る |
| 広い画面の目次の項目を押す                                  | なし                               | 見出しまでスクロールする                                                  | 見出しと、それに続く本文 | 次の Tab で、その章の最初のリンクかボタンに移る                        |
| 狭い画面の目次を押す (Enter も同じ)                         | なし                               | 目次を開く。もう一度押すと閉じる                                          | 章の一覧                 | 押した目次に残る                                                       |
| 狭い画面の目次の項目を押す                                  | なし                               | 目次を閉じ、見出しまでスクロールする                                      | 見出しと、それに続く本文 | 次の Tab で、その章の最初のリンクかボタンに移る                        |
| `↑` を押す                                                  | 1画面分より上にいるとき (出さない) | 先頭までスクロールする。`↑` は消える                                      | 題                       | 本文の入口。次の Tab で一覧へ戻るリンクに移る                          |
| タブを押す (左右の矢印キー、Home / End も同じ)              | なし                               | 選んだ中身に入れ替える。矢印キーは端で回り、Home は最初、End は最後を選ぶ | 選んだ中身               | 選んだタブに残る                                                       |
| 横に続く表、数式、コードを動かす (スワイプ、左右の矢印キー) | 幅に収まっているとき               | 枠の中だけが横に動く                                                      | 隠れていた列や続き       | 枠に残る                                                               |
| 前後の記事を押す                                            | なし                               | その記事を開く                                                            | 記事の冒頭               | 新しいページの先頭                                                     |
| 一覧へ戻るリンクを押す                                      | なし                               | トップの制作物の一覧を開く                                                | 制作物の一覧の先頭       | 次の Tab で絞り込みの先頭に移る                                        |
| 準備中のページで、公開中の記事を押す                        | なし                               | その記事を開く                                                            | 記事の冒頭               | 新しいページの先頭                                                     |

## 未対応

| 対象                                                                                | 目指す形                                                                                                       | 今の実装                                                                                                                        |
| :---------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------ |
| `Article_Metrics`                                                                   | 要点の後に置き、文字を要点より目立たない大きさにする。略語には短い説明を添える                                 | 要点の前にあり、数値の文字も要点より大きい。幅 390px では、要点が最初の画面に入らない。`T1/T2` などの略語は、本文まで説明が無い |
| `Article_Notice`                                                                    | 題のすぐ下に置き、最初の画面に入れる                                                                           | 数値の枠と GitHub のボタンの後にあり、幅 390px では最初の画面に入らない                                                         |
| `Article_WipLinks`                                                                  | GitHub へのボタンは1つにする                                                                                   | 冒頭と案内の枠の2か所に、同じ行き先のボタンがある                                                                               |
| `Article_Body`                                                                      | リンクになっているコードと、ただのコードを見分けられるようにする                                               | 色、枠、背景がどちらも同じで、違いは細い下線だけである                                                                          |
| `Article_Body`                                                                      | 横に続きがある表、数式、コードは、続きのある端を薄くする                                                       | 端で切れるだけで、続きがあることを示していない                                                                                  |
| `Article_Body`                                                                      | 表と数式の枠は、横に動かせるときだけ Tab で止まる。読み上げの名前は、何の表か分かるものにする                  | 幅に収まっていても止まる。名前はすべて「表」か「数式」である                                                                    |
| `Article_Toc`                                                                       | 広い画面では、読んでいる章の印が常に目次の中に見える                                                           | 目次が画面の高さに収まらないと、後半の章の印が目次の枠の外に隠れる                                                              |
| `Article_Tabs`                                                                      | 単位とファイル名は、元の大文字と小文字のまま出す                                                               | `ms` が `MS`、ファイル名が大文字で出る                                                                                          |
| `Article_Tabs`                                                                      | 見比べてほしい内容は、タブで隠さず並べて見せる                                                                 | `sokuto` の記事で、2つの方式の対比を1つずつしか見られない                                                                       |
| `Article_Runner`                                                                    | 狭い画面でも、何をするボタンかが読めるようにする                                                               | ラベルが途中で切れ、「ターミナルで再現」が見えない                                                                              |
| `Article_PrevNext`                                                                  | 「新しい記事」「古い記事」と日本語で示す。題は省略しない                                                       | `PREV DOSSIER` が新しい記事、`NEXT DOSSIER` が古い記事を指す。長い題は末尾が切れる                                              |
| `Article_Back`、`Article_Run`、`Article_WipLinks`、本文の中の Playground へのボタン | 幅 640px 未満とタッチ端末では、押せる高さを 44px 以上にする                                                    | 高さは、一覧へ戻るリンクが 16px、ほかのボタンは 34〜38px                                                                        |
| `Article_Toc`                                                                       | 幅 1024px 以上のタッチ端末でも、押せる高さを 44px 以上にする                                                   | 右の目次の項目は 23〜40px                                                                                                       |
| `Article_Meta`                                                                      | 文字を 200% に拡大しても、行を折り返して画面の幅に収める                                                       | 状態と更新日の行が折り返さず、幅 390px ではページ全体が横に広がる                                                               |
| `Article_Meta`                                                                      | 位置は変えず、同じ値は1回だけ出す                                                                              | `OSS` が、題の上と右上の2回出る。fidelogic-vault の記事では、版も補足の行と数値の枠に出る                                       |
| `Article_Body`                                                                      | 文中のコードは、枠を付けず、本文に近い色と淡い面で示す。シアンはリンクだけに使う                               | 押せないコードもすべてシアンで枠が付き、文章より目立つ。sokuto の記事では448個あり、計測値にも使っている                        |
| `Article_Body`                                                                      | 表の見出しは、単位と名前を元の大文字と小文字のまま出す                                                         | 大文字にそろえるため、`ms` が `MS`、`MiB` が `MIB`、`macOS` が `MACOS` になる                                                   |
| `Article_Body`                                                                      | 章の区切り方を記事の間でそろえ、線を重ねない。末尾の「詳しい仕様・リポジトリ文書」は、章と同じ段の見出しにする | sokuto の記事だけ、章の間の線と見出しの下線が二重になる。末尾の節は1つ下の段で、目次では最後の章の一部に見える                  |
| `Article_Links`、`Article_End`、`Article_Back`、`Article_WipLinks`                  | ボタンとリンクの文言を日本語にする                                                                             | `View on GitHub` や `Back to Index of Works` が英語である                                                                       |
