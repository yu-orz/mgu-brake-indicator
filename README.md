# ブレーキインジケータ

2022年後期型 BMW X3 G01 xDrive20d、iDrive 7 向けの試作アプリです。メーターにブレーキ操作を推定するランプと試験用の相対3段階バーを表示します。HUD、カメラ、サラウンドビューは使いません。

**0.3.0 の実車確認は未実施です。** 初回は手動起動で、メーター表示と信号ログはオフです。設定はアプリのデータ領域に保存されます。運転判断には純正表示を使用してください。走行中の設定やログ確認は避けてください。

## MGU Store に追加する

1. このツリーを GitHub のブランチに公開します。ルートの `mgu-repo.json`、`apps/`、`vendor/` が必要です。ローカルだけの変更は Store から取得できません。ビルド済みの `dist/` や BMW の SDK を登録する必要はありません。
2. MGU Store の Python ビルド環境と Cluster renderer（`cluster-render` 0.4.0 以上）を確認します。最低バージョンは Cluster+ の指定に合わせました。
3. Store の **Sources → Add source** に `yu-orz/mgu-brake-indicator` を入力します。フォークした場合は公開先に置き換えてください。**Branch** で手順1のブランチを選び、一覧を更新します。リリースの作成は不要です。
4. 「ブレーキインジケータ」0.3.0 を選んでインストールします。Store が再起動を求めた場合は停車状態で案内に従います。iDrive のアプリ一覧から起動します。

[Store のソース追加手順](https://github.com/robertnisipeanu/mgu-store#sources)と[ソースビルド仕様](https://github.com/robertnisipeanu/mgu-store/blob/main/docs/PUBLISHING.md#3-repo-tree)を参照しています。

## 0.3.0 の実車確認

0.2.0 で地図外表示時に右側のシフト表示などが消えたため、更新時も初回は全スイッチをオフに戻します。表示を有効にすると地図内左下が初期位置です。以後の設定は保存されます。**両方の購読を許可**してください。ログやメーターを有効にしなくても設定画面先頭に診断行が出ます。

1. 平坦で安全な場所に停車し、P とパーキングブレーキで車両が動かないことを確認します。他の重畳アプリを停止し、純正表示を確認します。
2. 設定画面で解放 → 軽く踏む → 深く踏む → 数秒保持 → 解放を数回繰り返します。例は `BLS 42 / DSC 19  踏込  OFF`（数値は模擬値）。BLS は dummy2、DSC は statusBrakingDriver の受信値です。末尾 OFF はメーター設定です。診断行は変化時に最大毎秒5回更新します。長い列挙名は最大32文字です。
3. `-` は未受信・切断、`?` は値なし・型不明、`!` は無効または期限切れです。「確認中」「不一致」「未受信」「無効」「期限切れ」はすべて非表示です。片方のみ変化、保持中の期限切れ、踏み方と逆の判定があれば表示はオフのままにしてください。
4. 必要な場合のみ「信号ログを記録（停車時用）」をオンにし、比較後にオフにします。アプリ領域 `oap_<uid>/data/yuorz_brake_indicator.log` に各信号の raw と decoded（各最大毎秒5件）、判定・表示要求の変化、renderer の状態・理由を記録します。短い変化は抜けることがあります。約256 KiBで1世代退避します。
5. 操作と判定が保持中も一致する場合に限り「メーターに表示」をオンにします。手順2を繰り返し、踏込時だけ小さな赤丸と3区画のバーが現れ、解放時に丸もバーも消えることを確認します。赤い区画数は実験的な相対段階です。非表示を解放と解釈しないでください。
6. 「地図外に表示（試験用）」と「右下に表示（オフで左下）」の組み合わせで下表の4か所を試します。各位置で表示オフ・踏込・解放直後・数秒後を比較し、シフト、警告灯、速度、ACC、ナビ案内、右側の情報欄を確認します。メーターモード変更後も比較します。警告や自動制動を故意に発生させないでください。
7. 純正表示の欠落・重なり・点灯残りがあれば直ちに表示をオフにして復帰を確認します。地図外で右側が消える場合は位置を変えるだけで解決したと判断せず、地図外表示の使用を中止してください。発生位置、モード、復帰までの時間を記録します。

### ACC で消える場合

停車時に可能な範囲で ACC 待機前後を比較します。待機と制御中は区別してください。制御中の確認は安全を確保できる管理された試験環境で、同乗の記録担当者が通常の操作を観察します。運転者は設定操作・診断確認をせず、事前設定は停車中に済ませます。純正運転支援ビューの有無、手動踏込の前後（ACC解除を含む）、ペダルを離した状態での減速時を区別します。

| 診断・ログ | 切り分け |
| --- | --- |
| BLS または DSC 期限切れ | 当該信号が500 ms以上無更新。変化通知のみの可能性もあり、通信断とは断定できません |
| 無効・不一致 | 生値と列挙定義・段階を確認。自動制動とペダルの差、通知の時間差も候補です |
| 踏込で request が数値、map waiting/parked 等 | アプリは表示要求中。target の holder・reason、layer の理由と純正ビューを照合します |
| 接続待ち・error・refused | renderer の接続、対応ターゲット、拒否理由を確認します |
| shown/shown なのに見えない | target/layer は表示を報告。実際の重なりや描画欠落は別途確認します |

## 判定根拠と描画

- [BimmerVision の信号定義](https://github.com/Hexphase/BimmerVision/blob/main/recorder/files/oem-signals.js#L3-L7)と[デコード](https://github.com/Hexphase/BimmerVision/blob/main/recorder/files/oem-signals.js#L162-L176)に従い、Powertrain.InformationVehicleDrive.dummy2 の BLS_MINUS_BETAETIGUNG をオン、KEINE_BLS_MINUS_BETAETIGUNG をオフとします。数値は車載列挙定義から解決します。ACCで極性が反転する根拠も、実際の制動灯やペダル踏力との一対一対応も確認できません。
- VehicleStabilizationManagement.StabilizationManagement.statusBrakingDriver は6ビット UInt8。16/24、17/25、19/27、23/31 を順に相対段階0〜3とする実験的な解釈です。他の値は無効です。[Cluster+](https://github.com/chyiz/idrive7-cluster-plus/blob/main/apps/cluster_metrics/signals.js#L3214-L3223) は走行条件から休止値を推定し、[G30で通常制動中も反応しない旨](https://github.com/chyiz/idrive7-cluster-plus/blob/main/apps/cluster_metrics/signals.js#L4672-L4676)を記しています。G01 での妥当性は未確認です。
- 各信号を独立保持し、両方が500 ms未満でオン＋正段階、またはオフ＋0の一致が100 ms継続したときに判定を確定します。踏込のみ表示し、解放は診断行だけに残します。段階間の変化は踏込判定を中断しません。無効・不一致・切断で直ちに表示を取り下げ、期限は50 ms周期でも確認します。時間は暫定値です。両信号が同じ方向に誤る場合や通知が止まる場合には正しい操作を保証できません。
- [Cluster+ の DSC デコーダー](https://github.com/chyiz/idrive7-cluster-plus/blob/main/apps/cluster_metrics/signals.js#L70-L109)には油圧（0xDBE5/0xDB29）とペダル変位（0xDBF5、mm）があります。いずれも診断要求が必要で、踏力の直接計測ではありません。本アプリは SOME/IP インスタンス1の2フィールドの購読のみです。ECU 診断、制御、外部送信はありません。
- [cluster-render の退避仕様](https://github.com/robertnisipeanu/idrive-apps/blob/main/native/cluster-render/README.md#L173-L178)では運転支援ビュー（0x111）中は map が退避し、終了後標準で1500 ms待って戻ります。導入版と設定に依存します。ACCオンだけで必ず退避するとは限りません。座標や z、再送だけでこの退避は解除できません。
- [Cluster+ の配置定義](https://github.com/chyiz/idrive7-cluster-plus/blob/main/apps/cluster_metrics/overlay_renderer.js#L171-L229)を参考に、地図内は左右下部の枠内で速度用領域（x < 220）と中央経路（x=368〜680）を避け、地図外は旧位置 (1257,609) を廃止し左右の最下隅に移しました。各座標はターゲット内の左上で、描画サイズは64×16 px、赤丸は直径約10 px、背景は透明です。

| ターゲット | 左下（初期位置） | 右下 |
| --- | --- | --- |
| map 1088×480、z=20 | (264,406) | (720,406) |
| panel 1920×720、z=12 | (34,668) | (1832,670) |

非排他・contend=false で、50 ms周期で確認し、変化時・表示復帰時と表示要求中500 msごとに画像を送ります。解放・異常時にはレイヤーを削除します。[renderer の仕様](https://github.com/robertnisipeanu/idrive-apps/blob/main/native/cluster-render/README.md#L110-L146)では、panel 使用中は座標にかかわらず純正メディア欄が消え、終了後もターゲットの退避まで時間がかかる場合があります。シフト表示消失の原因は未確定です。警告時のスロットロックは車両と renderer に依存し、全警告との非干渉は未確認です。

## 未確認事項

- G01 のソフトウェア版における両インターフェースの公開、購読権限、列挙名、ビット配置、通知周期。変化時だけ通知される車両では踏み続けても表示が消えます。
- スイッチと運転者の操作との対応、Auto Hold・ACC・自動制動時の違い、相対段階の意味。制動灯の実点灯も保証できません。
- 対象車での Store インストール、SDK リンク、手動起動後のバックグラウンド継続、スリープ復帰、設定保持、日本語表示、ログ取得方法。
- 地図レイヤーの利用可否、全メーターモード・警告・ナビ・他アプリとの干渉。警告を検知して退避する機能はありません。

## 開発と構成

リポジトリ直下で実行します。Node.js と Python 3 を使用し、npm インストールや SDK の取得は不要です。

```sh
node test/check.js
python3 test/package.py
python3 vendor/mgu-kit/tools/build.py --omit-sdk yuorz_brake_indicator
```

最初の2つは模擬入力のテストと、Store に宣言したファイルだけで行うパッケージ検査です。最後のコマンドで Store 用の `dist/yuorz_brake_indicator@0.3.0.tgz` とローカル用の展開ツリー、`.mgu` が生成されます。車載の Node.js 8.16.2 と実機の renderer での動作検証は別途必要です。

- `mgu-repo.json` と `apps/yuorz_brake_indicator/app.json` に配布定義、信号、設定項目を記述しています。
- 同ディレクトリの `main.js` が起動、`controller.js` が購読と表示制御、`indicator.js` が判定と描画、`icon.png` がアプリアイコンです。
- `cluster_render_client.js` は [Redline のクライアント](https://github.com/cauliflowermossgrape/idrive7-apps/blob/main/apps/redline/cluster_render_client.js) です。配布条件は同ディレクトリの `LICENSE` と `NOTICE` にあります。
- `vendor/mgu-kit/` は [mgu-kit](https://github.com/chyiz/mgu-kit/tree/65b97d7092d05bcf1df89eb02593696826238197) のビルドと実行に使う部分です。時計購読、汎用の車両メソッド呼び出し・書き込み・ポーリングを除き、購読先の切断通知を追加しました。BMW の `oap-sdk` はヘッドユニット側で供給されます。
