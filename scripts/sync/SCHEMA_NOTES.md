# SchaleDB 実データの確認結果

確認日: 2026-12-02（JST）

同期スクリプトとアプリが前提にしている SchaleDB のエンドポイント、データ構造、好感度の計算規則を、実データとライブのフロントエンドで確かめた結果をまとめる。SchaleDB の仕様が変わったときは、この内容と `endpoints.ts`、`normalize.ts`、`src/domain/favor.ts` を合わせて更新する。

## エンドポイント

| 用途 | URL | 結果 |
| --- | --- | --- |
| 生徒データ | `https://schaledb.com/data/jp/students.min.json` | 200、`application/json`、約 1.7 MB |
| アイテムデータ | `https://schaledb.com/data/jp/items.min.json` | 200、`application/json`、約 0.8 MB |
| 共通設定 | `https://schaledb.com/data/config.min.json` | 200、`application/json`、約 23 KB |
| 生徒アイコン | `https://schaledb.com/images/student/icon/{Id}.webp` | 200、`image/webp`（120×120） |
| 贈り物アイコン | `https://schaledb.com/images/item/icon/{Icon}.webp` | 200、`image/webp`（146×116） |

### レスポンスヘッダ

- JSON: `ETag` あり、`Last-Modified` なし、`Cache-Control: public, max-age=0, must-revalidate`。
- `Accept-Encoding: gzip` を付けたリクエストには弱い ETag（`W/"..."`）が返る。この値を `If-None-Match` に付けて送ると 304 が返る。
- 画像: `ETag` あり、`Cache-Control: public, max-age=2678400, must-revalidate`。
- 存在しない画像の URL でも、ステータス 200・`Content-Type: text/html` で HTML が返る（SPA のフォールバック）。このため同期スクリプトは `Content-Type` が `image/` で始まらない応答を取得失敗として扱う。

## JSON の構造

`students.min.json` と `items.min.json` のトップレベルは、ID の文字列をキーにしたオブジェクト。正規化処理は旧来の配列形式も受け付ける。

### 生徒（`students.min.json`、283 件）

アプリで使うフィールド:

| フィールド | 型 | 内容 |
| --- | --- | --- |
| `Id` | number | 生徒 ID |
| `DefaultOrder` | number | 実装順。0 始まりの整数（例: アル 0、シロコ 10、初音ミク 73、シロコ＊テラー 190） |
| `Name` | string | 日本版の表示名。衣装違いは `アズサ（水着）` のように括弧書き |
| `PathName` | string | URL 用の英字名（例: `aru`、`azusa_swimsuit`） |
| `School` | string | 学園キー（`Gehenna`、`Abydos`、`Sakugawa`、`ETC` など 16 種） |
| `Club` | string | 部活キー |
| `StarGrade` | number | 初期の星（1〜3） |
| `IsReleased` | boolean[3] | `[日本版, グローバル版, 中国版]` の実装状況。`config.min.json` の `Regions` の並び（`Jp`、`Global`、`Cn`）と同じ |
| `FavorItemTags` | string[] | 好みのタグ（0〜5 件） |
| `FavorItemUniqueTags` | string[] | その生徒固有の好みのタグ（1〜2 件） |
| `FavorAlts` | number[] | 同じキャラクターの別衣装の ID |
| `SearchTags` | string[] | 検索用の別名（例: `水着アズサ`、`おじさん`）。多くは空配列 |
| `FamilyName` / `PersonalName` | string | 姓・名 |
| `FamilyNameRuby` / `PersonalNameRuby` | string | 姓・名の読み（ひらがな。名の読みは空のことが多い） |
| `StyleId` | number（一部のみ） | 同じ生徒の別スタイル。`0` が基本、`1` 以上が別スタイル（例: ホシノ（臨戦）の 10098 と 10099） |

- 読み仮名の専用フィールドは `FamilyNameRuby` / `PersonalNameRuby`。アプリの検索では、表示名、姓名、読み、`SearchTags`、`PathName` を対象にする。
- SchaleDB の生徒一覧は `StyleId > 0` の項目を表示しない。正規化処理でも同じく除外する（2026-12-02 時点で 2 件）。
- 2026-12-02 時点の日本版データでは、全生徒が `IsReleased[0] === true`。
- コラボ生徒の一部は `FavorItemTags` が空配列。
- コラボ生徒の学園は `Tokiwadai`（常盤台）、`Sakugawa`（柵川）、`ETC`。アプリの表示と絞り込みでは、`Tokiwadai` と `Sakugawa` を `ETC`（その他）にまとめる。

#### 名前順の並べ替えキー

アプリの生徒一覧は、実装順（`DefaultOrder`）と名前順で並べ替えられる。名前順のため、同期スクリプトは生徒ごとに読みのキー（`sortKey`、ひらがな）を作る。

表示名がカタカナでない生徒は 5 人（初音ミク、御坂美琴、食蜂操祈、佐天涙子、シロコ＊テラー）。`PersonalName` が漢字の生徒（美琴、操祈、涙子）だけ、`PersonalNameRuby` に名の読みがある。`PersonalName` の先頭に空白が入っている生徒が 3 人いる（`" コトリ"`、`" 美琴"`、`" セナ"`）。シロコ＊テラーは姓名がシロコと同じだが、シロコの `FavorAlts` には含まれていない。

キーは次の規則で作る。

1. 表示名の末尾の括弧書き（`（水着）` など）を除いたものを基本の名前とする。姓、名、読みは前後の空白を除いて使う。名の読みが空なら名をそのまま読みとする。
2. 基本の名前が「姓＋名」と一致すれば、姓の読み＋名の読み（御坂美琴 → `みさかみこと`、初音ミク → `はつねみく`）。
3. そうでなく、基本の名前が名で始まれば、名の読み（ホシノ（水着） → `ほしの`、シロコ＊テラー → `しろこ`）。
4. どちらでもなければ、基本の名前そのもの。
5. 最後に NFKC で正規化し、カタカナをひらがなに変え、空白と記号（`＊`、`・`、括弧）を除く。長音 `ー` は残す。

同じ生徒の別衣装は同じキーになり、アプリでは同じキーの中を実装順に並べる（シロコは 10 → 64 → 146 → 190）。キーにひらがなと `ー` 以外の文字が残った場合、同期スクリプトは警告を出す。新しいコラボ生徒が加わったときに規則を見直すための目印にする。`DefaultOrder` が読めない生徒は末尾に並べ、同じく警告を出す。

サンプル（関係するフィールドのみ）:

```json
{
  "Id": 10000,
  "Name": "アル",
  "PathName": "aru",
  "School": "Gehenna",
  "Club": "Kohshinjo68",
  "StarGrade": 3,
  "IsReleased": [true, true, true],
  "FavorItemTags": ["ak", "aV"],
  "FavorItemUniqueTags": ["BD"],
  "FavorAlts": [10031, 10089],
  "SearchTags": [],
  "FamilyName": "陸八魔",
  "PersonalName": "アル",
  "FamilyNameRuby": "りくはちま",
  "PersonalNameRuby": ""
}
```

### 贈り物（`items.min.json` のうち `Category === "Favor"`、52 件）

| フィールド | 型 | 内容 |
| --- | --- | --- |
| `Id` | number | アイテム ID（SR は 5000 番台、SSR は 5100 番台と 5996〜5999） |
| `Name` / `Desc` | string | 名称と説明。名称に改行を含むものがある |
| `Rarity` | `"SR"` / `"SSR"` | レアリティ |
| `Quality` | number | SR は 3、SSR は 4 |
| `Tags` | string[] | 贈り物のタグ（重複なし） |
| `Icon` | string | アイコン名（例: `item_icon_favor_0`） |
| `ExpValue` | number | 反応段階「普通」での好感度上昇量 |
| `IsReleased` | boolean[3] | 生徒と同じ並び |
| `Craftable` | boolean[3] | 製造で入手できるか |
| `CraftQuality` | number（一部のみ） | 製造関連の値（SR は 20、通常の SSR は 50） |
| `ShiftingCraftQuality` | number（SR のみ） | 製造関連の値（SR は 20） |
| `StageDrop` / `Shop` | boolean[3] | 入手経路 |

- `SubCategory` フィールドはない。
- `ExpValue` は SR が 20、通常の SSR が 60。SSR のうち 5998・5999 の 2 件だけは 20。
- テイラーメイドを直接表すフィールドは見当たらない。製造関連のフィールド（`Craftable`、`CraftQuality`、`ShiftingCraftQuality`）があるだけで、アプリでは `Craftable[0]` を `craftable` として保持する。
- `Tags` には全贈り物に付く分類用のタグ（SR の `K`、`DV`、通常の SSR の `K`、`Dv`）が含まれる。これらはどの生徒の好みにも含まれないため、計算には影響しない。
- 2026-12-02 時点では、全贈り物が `IsReleased[0] === true`。
- アイコン名（`Icon`）は英数字と `.`、`_`、`-` だけで構成されている。同期スクリプトはこれ以外の文字（パス区切りや `..`）を含むアイコン名の贈り物を取り込まない。

#### `Tags` の値

`Category === "Favor"` の全 52 件に現れる `Tags` の値は、重複を除いて 498 種類（大文字小文字を区別し、文字コード順に並べた）。

4 件以上の贈り物に付いているタグ: `K`（48 件）、`DV`（35 件）、`BC`（17 件）、`Dv`（13 件）、`BB`（7 件）、`al`（6 件）、`aJ`、`ak`（各 5 件）、`eB`、`Bb`、`Gi`、`Bc`（各 4 件）。

```text
BA BB BC BE BF BH BI BJ BK BL BN BO BP BQ BR BS BT BV BW BX
BY Ba Bb Bc Be Bf Bj Bo Bq Br Bs Bu Bv Bw By Bz CX CY CZ Cx
Cy Cz DD DF DJ DK DL DT DU DV DX DY DZ Dc Dd De Df Di Dj Ds
Du Dv Dw Dx Dy Dz EA EB EC ED EE EF EI EJ EK EM EN EO EP EQ
ER ES ET EV EW EX EY EZ Eb Ec Ed Ee Ef Eh Ei Ej Em En Eo Ep
Eq Er Es Et Eu Ev Ew Ex Ey Ez FC FD FE FF FG FH FI FP FR FS
FT FZ Fc Fd Fe Ff Fg Fh Fi Fs Ft Fy Fz GA GC GD GE GF GG GH
GI GJ GL GM GN GO GP GS GT GU GV GW Ga Gb Gc Gd Ge Gf Gg Gh
Gi Gj Gk Gl Gm Go Gp Gr Gs Gt Gu Gv Gz HA HB HE HF HG HH HI
HJ HK HL HM HN HO HR HS HT HU HV HW Ha Hb Hd He Hf Hg Hh Hi
Hk Hl Hm Hn Ho Hq Hr Hs Hu Hv Hw Hz IA IB IC ID IE IF IG IH
II IP IQ IR IS IT IV IW IX IY IZ Ia Ib Ic Id If Ig Ih Ii Ip
Iq Ir Is It Iu Iv Iw Ix Iy K aJ aK aL aM aN aO aP aQ aR aS
aT aU aV aW aX aY aZ aj ak al am an ao ap aq ar as at au av
aw ax ay az bA bB bD bE bF bG ba bb bc bd bf cA cF cG cH cK
cL cM cP cb ce cf cg ci cj ck cl cn co dA dB dC dD dE dF dG
dH dI dJ dK dL dM dN dO dP dQ dR dS dW dX dZ da db dc dd de
df dg dh di dj dk dl dm dn do dp dq dr ds dw dz eA eB eC eD
eE eH eI eJ eL eM eN eO eP eQ eR eS eT eb ec ed ee eg eh ei
ek el em en ep eq er es et ew fA fB fC fD fE fG fH fI fS fT
fX fY fZ fb fc fd fe ff fg fh fs ft fx fy fz gA gB gC gD gE
gF gG gH gI gJ gL gM gO gP gQ gY gZ ga gb gc ge gf gg gh gi
gj gk gl gn go gp gy gz hA hB hC hD hK hL hM hN hQ hR hS hT
hU hZ ha hb hc hj hk hl hm hp hq hr hs ht hy hz iB iC iD iI
iJ iK iL iM iN iO iQ ia ib ic ih ii ij ik il im in ip
```

サンプル（SR）:

```json
{
  "Id": 5000,
  "IsReleased": [true, true, true],
  "Category": "Favor",
  "Rarity": "SR",
  "Quality": 3,
  "Tags": ["K", "DV", "aK", "ap", "Bo", "cP", "fT", "Gv", "gb", "Ia"],
  "ShiftingCraftQuality": 20,
  "CraftQuality": 20,
  "ExpValue": 20,
  "Craftable": [true, true, true],
  "StageDrop": [false, false, false],
  "Shop": [false, false, false],
  "Icon": "item_icon_favor_0",
  "Name": "ウェーブキャットの枕"
}
```

サンプル（SSR、`Tags` は先頭のみ）:

```json
{
  "Id": 5100,
  "IsReleased": [true, true, true],
  "Category": "Favor",
  "Rarity": "SSR",
  "Quality": 4,
  "Tags": ["K", "Dv", "BC", "aK", "Bf", "de", "..."],
  "CraftQuality": 50,
  "ExpValue": 60,
  "Craftable": [true, true, true],
  "Icon": "item_icon_favor_lv2_0",
  "Name": "レースの枕"
}
```

特別な SSR 贈り物（製造不可）:

| Id | 名称 | `ExpValue` | `Tags` |
| --- | --- | --- | --- |
| 5996 | さわやかな花束 | 60 | `BC`、`Bc`、`ew` |
| 5997 | 美しい花束 | 60 | `BC`、`Bc`、`ew` |
| 5998 | 初音ミクのフォトカード | 20 | `BC`、`Bc` |
| 5999 | きらめきの花束 | 20 | `BC`、`Bc` |

### 共通設定（`config.min.json`）

- トップレベルのキー: `build`、`Regions`、`CommonFavorItemTags`、`TypeEffectiveness`、`StatLimit`、`PotentialMaterial`。
- `CommonFavorItemTags`: `["BC", "Bc", "ew"]`。全生徒が好むとみなされる共通タグ。
- `Regions` の並びは `Jp`、`Global`、`Cn` で、`IsReleased` などの配列のインデックスに対応する。

## 好感度の計算規則

SchaleDB の生徒ページの「贈り物」欄（フロントエンドの `StudentGifts` モジュール、`https://schaledb.com/assets/` 以下の JS）の処理を読んで確かめた規則:

```text
生徒のタグ = FavorItemTags ＋ FavorItemUniqueTags ＋ CommonFavorItemTags
一致数     = 贈り物の Tags のうち、生徒のタグに含まれるものの数
反応段階   = min(一致数, 3)
好感度     = ExpValue × (1 + 反応段階)
```

1. `FavorItemUniqueTags` は通常のタグと同じく 1 件 = 1 として数える。重み付けはない。
2. 共通タグ（`BC`、`Bc`、`ew`）は全生徒のタグに加わる。通常の SSR 贈り物には `BC` が付いているため、どの生徒でも反応段階は 1 以上になる。
3. SSR 贈り物の最低の上昇量は、通常の SSR（`ExpValue` 60）で +120。SR の最低は +20。
4. 一致数の上限は 3（反応段階 3、好感度は `ExpValue` の 4 倍）。

段階の値は次のとおり。

| 反応段階 | 表示 | SR（20） | 通常の SSR（60） |
| --- | --- | --- | --- |
| 0 | 普通 | +20 | （該当なし） |
| 1 | 効果中 | +40 | +120 |
| 2 | 効果大 | +60 | +180 |
| 3 | 効果特大 | +80 | +240 |

- 花束 5996・5997 は共通タグ 3 件だけで構成されているため、全生徒で +240（反応段階 3）。
- 5998・5999 は共通タグ 2 件で `ExpValue` 20 のため、全生徒で +60（反応段階 2）。
- SchaleDB の画面は、共通タグ以外の一致がある贈り物（反応段階が共通タグの数を上回るもの）だけを「好きな贈り物」として表示する。アプリではこの「共通タグだけで得られる段階」を、その贈り物の最低段階として扱う。
- 2026-12-02 時点の全生徒・全贈り物で、4 件以上一致する組み合わせ（上限 3 が効く組み合わせ）が存在する（例: ココナ × ミルフィーユの正統派パフェ）。

## 同期スクリプトの前提

- JSON は毎回 `If-None-Match` を付けて取得し、304 ならキャッシュを使う。
- 200 で受け取った JSON は、パースでき、かつエンドポイントごとに想定した形のときだけキャッシュと ETag を更新する。形が違う応答（`{"error":{...}}` のようなエラーのオブジェクトや `null`、`{"Regions":null}` など）は取得失敗として扱い、キャッシュを使う。
  - 生徒: 配列またはオブジェクトで、数値の `Id`・空でない `Name`・配列か真偽値の `IsReleased`・配列の `FavorItemTags` か `FavorItemUniqueTags` を持つ項目が 1 件以上ある
  - アイテム: 配列またはオブジェクトで、`Category === "Favor"`・数値の `Id`・空でない `Name`・`Rarity` が `SR` か `SSR`・安全な `Icon`・数値の `ExpValue` を持つ項目が 1 件以上ある
  - 設定: オブジェクトで、`Regions` が空でない配列、`CommonFavorItemTags` は省略されているか配列
- 画像はキャッシュにないもの、前回失敗したもの、キャッシュのファイルの SHA-256 がマニフェストと一致しないものだけを取得する。`--offline` では一致しない画像を取得失敗として数え、公開する画像と指紋が必ず一致するようにする。
- `--revalidate-images` を付けたときだけ、キャッシュ済み画像にも条件付き GET を送る。GitHub Actions のワークフローでは、手動実行（`workflow_dispatch`）の入力 `revalidate_images` を `true` にしたときだけこのオプションを付ける。毎日の定期実行では付けず、画像の再確認による通信を増やさない。
- `public/schaledb/` は `.cache/schaledb/` の一時ディレクトリで組み立ててから入れ替える。組み立ての途中で失敗した場合、`public/schaledb/` には手を付けない。組み立てたディレクトリを `public/schaledb/` へ移す段階で失敗した場合は、退避しておいた元のディレクトリを戻す。元に戻す操作も OS のエラーで失敗した場合は、元の内容が `.cache/schaledb/` 内の退避先に残り、そのパスをエラーメッセージに含める。
- `version.json` の `failedImages` には、取得できなかった画像の相対パスをソートして記録する。
- `public/schaledb/images-index.json` には、公開する画像ごとの SHA-256（`{ "schemaVersion": 1, "images": { "<相対パス>": "<SHA-256>" } }`、キーはソート済み）を書き出す。アプリはこのファイルを読み込まず、公開中の内容との比較にだけ使う。
- 公開中の `version.json` と比べてデータセットが同じで、画像の取得失敗の数だけが増えたときは、隣にある公開中の `images-index.json` を取得し、今回公開する画像がすべて同じ SHA-256 で載っているかを確かめる。すべて一致したときだけ一時的な失敗とみなし、デプロイしない（`images-degraded`）。内容が変わった画像や、以前失敗していて今回取得できた画像が 1 つでもあれば、または公開中の `images-index.json` を取得できなければ、デプロイする（`content-differs`）。
- 2026-12-02 時点で、データセットが参照する画像は 333 件（生徒 281 件、贈り物 52 件）。
