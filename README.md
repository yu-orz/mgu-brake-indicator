# ブレーキインジケータ

2022年後期型 BMW X3 G01 xDrive20d、iDrive 7 向けの試作アプリです。メーターにブレーキ操作を推定するランプと試験用の相対3段階バーを表示します。HUD、カメラ、サラウンドビューは使いません。

**0.4.0 の実車確認は未実施です。** 初回は手動起動で、メーター表示と信号ログはオフです。設定はアプリのデータ領域に保存されます。運転判断には純正表示を使用してください。走行中の設定やログ確認は避けてください。

## MGU Store に追加する

1. このツリーを GitHub のブランチに公開します。ルートの `mgu-repo.json`、`apps/`、`vendor/` が必要です。ローカルだけの変更は Store から取得できません。ビルド済みの `dist/` や BMW の SDK を登録する必要はありません。
2. MGU Store の Python ビルド環境と Cluster renderer（`cluster-render` 0.7.0 以上）を確認します。[0.7.0 でシーンの先読みが追加](https://github.com/robertnisipeanu/idrive-apps/blob/main/native/cluster-render/CHANGELOG.md#070)されました。
3. Store の **Sources → Add source** に `yu-orz/mgu-brake-indicator` を入力します。フォークした場合は公開先に置き換えてください。**Branch** で手順1のブランチを選び、一覧を更新します。リリースの作成は不要です。
4. 「ブレーキインジケータ」0.4.0 を選んでインストールします。Store が再起動を求めた場合は停車状態で案内に従います。iDrive のアプリ一覧から起動します。

[Store のソース追加手順](https://github.com/robertnisipeanu/mgu-store#sources)と[ソースビルド仕様](https://github.com/robertnisipeanu/mgu-store/blob/main/docs/PUBLISHING.md#3-repo-tree)を参照しています。

## 0.4.0 の実車確認

0.3.0 の G01 実車では、踏込から表示までの遅れ、地図内外・左右の全位置で右情報欄が消える現象、ACC 自動制動で点灯しない現象が報告されています。**右情報欄の消失は未解決です。** 更新時は全設定がオフに戻ります。以後は設定を保存します。

1. 安全な平坦地で停車し、P とパーキングブレーキで車両を固定します。他の重畳アプリを停止して純正表示を確認します。ペダル用の BLS・DSC、推定用の XCC・AX の購読を許可します。表示オフでも設定画面の診断行は更新されます（最大毎秒5回）。
2. 解放 → 軽い踏込 → 深い踏込 → 数秒保持 → 解放を繰り返します。生値と判定を記録し、保持中の期限切れ、逆の判定、不一致が続く場合は表示をオフのままにします。
3. 判定が合えば「メーターに表示」をオンにし、初回、連続操作、数秒空けた再踏込で、赤丸が出るまでの体感時間、画面切替感、解放時の消え方を比較します。設定画面の更新間隔はメーターの遅延測定には使えません。
4. 初期位置は地図内左下です。「地図外に表示（試験用）」と「右下に表示（オフで左下）」で位置を変更できます。表示オフ、オン・解放中、点灯中、解放直後、数秒後で右情報欄、シフト、警告、速度、ナビを比較します。**欠落・重なり・点灯残りがあれば表示をオフにし、純正表示の復帰を確認して試験を中止**してください。
5. **ACC の確認は推定機能の試験です。** 停車中に「ACC減速も表示（推定）」をオンにします。メーター表示オフでも判定を確認できます。管理された安全な環境で十分な車間距離を保ち、通常の追従中に自然に起きた減速だけを同乗者が観察します。急接近や急制動を誘発せず、運転者は設定操作・診断確認をしません。ACC 待機、定速追従、ペダルを離した追従減速、減速終了、手動踏込を区別します。

### 報告してほしい値

例（模擬値） `BLS 17 / DSC 16 / XCC 7/1 / AX 31900  ACC減速推定  map+ shown/shown`

- 各状態で診断行全体、メーターモード、純正運転支援ビューの有無、表示位置、遅れと右欄の復帰時間を記録してください。VIN や鍵は不要です。
- XCC は activeFuncLongitudinal と dispXCC.functionActive（真偽は1/0）、AX は換算前の前後加速度です。`-` は未受信・切断、`?` は欠損・型不明、`!` は無効または期限切れです。列挙名は最大32文字です。
- OFF はメーター無効、`+` は先読み対応、その後は target/layer の状態です。loaded は画面外で待機、waiting・parked は表示待ちです。shown/shown でも目視確認が必要です。
- 必要時のみ停車中に「信号ログを記録（停車時用）」をオンにし、比較後に戻します。`oap_<uid>/data/yuorz_brake_indicator.log` に各信号の raw と decoded（各最大毎秒5件）、判定・表示要求の変化、renderer の状態・理由を記録します。短い変化は抜ける場合があります。約256 KiBで1世代退避します。

## 公開実装との比較と判定根拠

- [BimmerVision](https://github.com/Hexphase/BimmerVision/blob/main/recorder/files/oem-signals.js#L162-L176) と同様に Powertrain.InformationVehicleDrive.dummy2 の BLS 列挙値を車載定義から読み、VehicleStabilizationManagement.StabilizationManagement.statusBrakingDriver の6ビット値 16/24、17/25、19/27、23/31 を相対段階0〜3と解釈します。BLS オンと正段階が揃えば即時点灯します。100 ms の確認待ちは廃止し、短い一致でも点灯し得ます。片方だけの踏込では点灯しません。
- [Cluster+ の縦方向表示判定](https://github.com/chyiz/idrive7-cluster-plus/blob/main/apps/cluster_metrics/signals.js#L543-L605) は待機やリミッターも含みます。本アプリは TrafficSignDisplayControl.displayDriverAssistanceLongitudinal で車載列挙値 XCC_AKTIV と functionActive が共に有効な場合に限定します。[CDS2](https://github.com/chyiz/idrive7-cluster-plus/blob/main/apps/cluster_metrics/signals.js#L2951-L2955) の statusLongitudinalAccelerationMassCenter.longitudinalAccelerationCentreOfGravity を [Cluster+ の換算式](https://github.com/chyiz/idrive7-cluster-plus/blob/main/apps/cluster_metrics/app.json)（UInt16 × 0.002 − 65 m/s²、採用範囲は暫定で ±20 m/s²）で読みます。
- **ACC 減速は推測です。** [Brake Test](https://github.com/cauliflowermossgrape/idrive7-apps/blob/main/apps/brake_test/main.js#L148) の減速判定約0.1 g を参考に、制御中かつ −1.0 m/s² 以下なら赤丸＋1区画を表示します。ペダル判定とは独立した OR 条件で、両方成立時はペダル段階を優先します。XCC は ACC 専用とは限らず、勾配、エンジンブレーキ、通常クルーズでも誤検出し得ます。弱い制動や停止保持は見逃します。油圧・制動灯・ACC 作動の証明には使えません。
- 各経路の2入力とも受信から500 ms未満が条件です。無効・不一致・切断・期限切れの経路を除外し、もう一方も成立しなければ消灯します。受信時と50 ms周期で確認します。変化通知のみの場合は保持中も消えます。非表示から解放とは判断できません。
- [Cluster+ の油圧利用](https://github.com/chyiz/idrive7-cluster-plus/blob/main/apps/cluster_metrics/signals.js#L2123-L2136) には外部データまたは DSC 診断要求（0xDBE5/0xDB29）が必要です。G01 での対応と診断通信の負荷が不明なため採用せず、SOME/IP インスタンス1の4フィールドの購読だけを行います。制御・書き込み・外部送信はありません。

## 描画と純正表示への影響

[cluster-render の ID7 仕様](https://github.com/robertnisipeanu/idrive-apps/blob/main/native/cluster-render/README.md#arbitration) では、panel 表示中は純正メディア欄（0x200）が退避します。map で右欄まで消える原因は未確定です。座標変更や画像縮小でスロット競合は解消できません。運転支援ビュー（0x111）中は map が退避し、標準で終了後1500 ms待ちます。ACC 減速を検出しても見えない場合があります。

[Redline](https://github.com/cauliflowermossgrape/idrive7-apps/blob/main/apps/redline/hud.js) は HUD を使い、[bimmer-lab の Cluster Themes](https://github.com/bimmer-lab/apps/tree/HEAD/apps/cluster_themes) は panel 全体を描き、Vector では楽曲情報を自前で表示します。純正右欄を維持できるメーター用スロットは確認できませんでした。[Cluster+ の配置](https://github.com/chyiz/idrive7-cluster-plus/blob/main/apps/cluster_metrics/overlay_renderer.js#L171-L229) の左下枠（map 182×68、panel 116×66）などを参考に、赤丸を維持してバーを短縮し全体を64×16から48×16 pxにしました。

| ターゲット | 左下（初期位置） | 右下 |
| --- | --- | --- |
| map 0x100、1088×480、z=20 | (264,406) | (720,406) |
| panel 0x203、1920×720、z=12 | (34,668) | (1832,670) |

表示設定がオンの間は画像レイヤーを保持します。[先読み対応](https://github.com/robertnisipeanu/idrive-apps/blob/main/native/cluster-render/PROTOCOL.md)なら preload を使い、解放時は透明画像を送って visible をオフにし、純正表示へ枠を返します。透明画像だけでは枠を占有します。非排他、contend=false、guide_hold=false で純正地図を奪わず、案内枠の抑制も要求しません。標準のフェード250 ms、panel の解放待ち3秒、先読み非対応時の再ロード、信号到着差などの遅れは残り得ます。

元から PNG 圧縮はありません。透明と3段階の RGBA を起動時に作り、変化・表示復帰時に送信します。500 ms の定期再送は廃止しました。切断時は再送キャッシュからレイヤーを削除し、判定入力を破棄します。再接続時は透明画像から始めます。

## 未確認事項

- G01 のソフトウェア版における各インターフェースの公開、購読権限、列挙名、ビット配置、通知周期。変化時だけ通知される車両では踏み続けても表示が消えます。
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

最初の2つは模擬入力のテストと、Store に宣言したファイルだけで行うパッケージ検査です。最後のコマンドで Store 用の `dist/yuorz_brake_indicator@0.4.0.tgz` とローカル用の展開ツリー、`.mgu` が生成されます。車載の Node.js 8.16.2 と実機の renderer での動作検証は別途必要です。

- `mgu-repo.json` と `apps/yuorz_brake_indicator/app.json` に配布定義、信号、設定項目を記述しています。
- 同ディレクトリの `main.js` が起動、`controller.js` が購読と表示制御、`indicator.js` が判定と描画、`icon.png` がアプリアイコンです。
- `cluster_render_client.js` は [Redline のクライアント](https://github.com/cauliflowermossgrape/idrive7-apps/blob/main/apps/redline/cluster_render_client.js) に preload 対応を追加したものです。配布条件は同ディレクトリの `LICENSE` と `NOTICE` にあります。
- `vendor/mgu-kit/` は [mgu-kit](https://github.com/chyiz/mgu-kit/tree/65b97d7092d05bcf1df89eb02593696826238197) のビルドと実行に使う部分です。時計購読、汎用の車両メソッド呼び出し・書き込み・ポーリングを除き、購読先の切断通知を追加しました。BMW の `oap-sdk` はヘッドユニット側で供給されます。
