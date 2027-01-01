# ブレーキインジケータ

2022年後期型 BMW X3 G01 xDrive20d、iDrive 7 向けの試作アプリです。メーターまたは HUD（ヘッドアップディスプレイ）にブレーキ操作を推定するランプと試験用の相対3段階バーを表示します。ランプの上に総走行距離とアプリの起動時刻・経過時間も表示できます。カメラ、サラウンドビューは使いません。

**0.6.1 の実車確認は未実施です。** 初回は手動起動で、メーター表示、HUD 表示、信号ログはオフです。設定はアプリのデータ領域に保存されます。運転判断には純正表示を使用してください。走行中の設定やログ確認は避けてください。

## 総走行距離・起動時刻・経過時間

停車中に「メーターに表示」または「HUDに表示（メーターより優先）」と「総走行距離・起動時刻・経過時間」をオンにします。両方の表示先がオンなら HUD のみ、両方オフなら表示しません。解放中も2行が残り純正表示に影響し得るため、追加表示の初期値はオフです。**0.6.1 への更新で全スイッチはオフ、送信先 URL は空に戻ります。**

```text
23817 km
09:15 +00:27
```

- 上段は `de.bmw.infotainment.KombiIF.statusRangeTankStatus.mileageKilometre` の総走行距離（整数 0〜16777214 km）です。未受信・無効・購読切断時は `-- km`。変化時のみの配信に備えて次の通知まで保持するため、通知が途絶えると古い値が残る場合があります。
- 下段左はアプリ起動時のローカル時刻（Date）です。KombiIF の `statusShowTimeDate` から初めて有効な車両時刻を受けた時点で、起動からの経過秒数を引いて日付をまたいでも一度だけ補正します。時・分は必須、秒の省略時は0秒です。範囲外、状態値15、付随する日付の欠損・不正値は採用しません。未受信時はアプリ時計のずれ、受信時は通知遅延や秒の省略により誤差が出ることがあります。
- 下段右は単調時計（`process.hrtime`）による経過時間（+時間:分、例は27分）です。24時間で折り返さず、1000時間以上は `+999h+`。停車、表示のオフ・再開、購読や描画の再接続では起点を変えず、アプリ再起動でリセットします。表示オフでも通知を購読します。

## MGU Store に追加する

1. このツリーを GitHub のブランチに公開します。ルートの `mgu-repo.json`、`apps/`、`vendor/` が必要です。ローカルだけの変更は Store から取得できません。ビルド済みの `dist/` や BMW の SDK を登録する必要はありません。
2. MGU Store の Python ビルド環境と Cluster renderer（`cluster-render` 0.7.0 以上）を確認します。[0.7.0 でシーンの先読みが追加](https://github.com/robertnisipeanu/idrive-apps/blob/main/native/cluster-render/CHANGELOG.md#070)されました。
3. Store の **Sources → Add source** に `yu-orz/mgu-brake-indicator` を入力します。フォークした場合は公開先に置き換えてください。**Branch** で手順1のブランチを選び、一覧を更新します。リリースの作成は不要です。
4. 「ブレーキインジケータ」0.6.1 を選んでインストールします。Store が再起動を求めた場合は停車状態で案内に従います。iDrive のアプリ一覧から起動します。

[Store のソース追加手順](https://github.com/robertnisipeanu/mgu-store#sources)と[ソースビルド仕様](https://github.com/robertnisipeanu/mgu-store/blob/main/docs/PUBLISHING.md#3-repo-tree)を参照しています。

## 0.6.1 の実車確認

0.3.0 の G01 実車では、踏込から表示までの遅れ、地図内外・左右の全位置で右情報欄が消える現象、ACC 自動制動で点灯しない現象が報告されています。**右情報欄の消失は未解決です。** 更新時は全スイッチがオフ、送信先 URL が未設定に戻ります。以後は設定を保存します。

1. 安全な平坦地で停車し、P とパーキングブレーキで車両を固定します。他の重畳アプリを停止して純正表示を確認します。ペダル用の BLS・DSC、推定用の XCC・AX の購読を許可します。表示オフでも設定画面の診断行は更新されます（最大毎秒5回）。
2. 解放 → 軽い踏込 → 深い踏込 → 数秒保持 → 解放を繰り返します。生値と判定を記録し、保持中の期限切れ、逆の判定、不一致が続く場合は表示をオフのままにします。
3. 判定が合えば「メーターに表示」をオンにし、初回、連続操作、数秒空けた再踏込で、赤丸が出るまでの体感時間、画面切替感、解放時の消え方を比較します。設定画面の更新間隔はメーターの遅延測定には使えません。
4. 初期位置は地図内左下です。「地図外に表示（試験用）」と「右下に表示（オフで左下）」で位置を変更できます。表示オフ、オン・解放中、点灯中、解放直後、数秒後で右情報欄、シフト、警告、速度、ナビを比較します。**欠落・重なり・点灯残りがあれば表示をオフにし、純正表示の復帰を確認して試験を中止**してください。
5. HUD 装備車では停車したまま「メーターに表示」をオフにし、「HUDに表示（メーターより優先）」をオンにします。診断行の `hud`、踏込時の HUD の赤表示とメーター右欄の維持、純正ポップアップ・リスト表示中の退避、解放時の消え方を確認します。異常時は手順4と同様に中止してください。HUD 非装備車では HUD に表示されません。
6. KombiIF の購読を許可し、停車中に追加表示をオンにします。純正の総走行距離と上段、起動時に控えた時刻と下段左、実際の経過分と下段右を照合します。表示を切って1分以上待ち、再表示時に経過が続き、アプリ再起動時に +00:00 に戻るか確認します。手順3〜5を追加表示ありでも繰り返し、踏込時の遅れ、解放時にランプだけ消えること、純正表示との重なり、追加表示オフでの復帰を確認します。
7. **ACC の確認は推定機能の試験です。** 停車中に「ACC減速も表示（推定）」をオンにします。メーター表示オフでも判定を確認できます。管理された安全な環境で十分な車間距離を保ち、通常の追従中に自然に起きた減速だけを同乗者が観察します。急接近や急制動を誘発せず、運転者は設定操作・診断確認をしません。ACC 待機、定速追従、ペダルを離した追従減速、減速終了、手動踏込を区別します。

### 報告してほしい値

例（模擬値） `BLS 17 / DSC 16 / XCC 7/1 / AX 31900  ACC減速推定  map+ shown/shown`

- 各状態で診断行全体、メーターモード、純正運転支援ビューの有無、表示位置、遅れと右欄の復帰時間を記録してください。VIN や鍵は不要です。
- XCC は activeFuncLongitudinal と dispXCC.functionActive（真偽は1/0）、AX は換算前の前後加速度です。`-` は未受信・切断、`?` は欠損・型不明、`!` は無効または期限切れです。列挙名は最大32文字です。
- OFF はメーターと HUD が両方オフ、`+` は先読み対応、その後は target/layer の状態です。loaded は画面外で待機、waiting・parked は表示待ちです。shown/shown でも目視確認が必要です。

### デバッグログの記録と送信（操作は停車中のみ）

1. 上記の比較を始める前に停車し、「信号ログを記録（停車時用）」をオンにします。メーター表示オフでも記録できます。比較後、停車して記録をオフにします。
2. 停車したまま、車載アプリの「サーバーとペアリング」を押します。
3. スマホで [https://mgu-debug.p-yamasoft.jp/pair](https://mgu-debug.p-yamasoft.jp/pair) を開き、車載画面の6桁のコードを入力して承認します。コードの有効期限は5分です。期限切れや失敗の場合は「サーバーとペアリング」を押し直してください。
4. 車載画面に「ペアリング完了」と表示され、送信先が「設定済み（mgu-debug.p-yamasoft.jp）」になったことを確認します。
5. 「デバッグログを送信」を1回押します。ペアリングだけではログは送信されません。

**0.6.1 への更新で送信先が消えるため、更新後はペアリングし直してください。** 送信先の表示は手入力の場合もホスト名のみで、パスやトークンは表示しません。

手入力も代替手段として使えます。ペアリング済みの URL は編集画面に読み込まれません。「送信先 URL を編集」で、固定の `https://` に続くホスト・任意のポート・パスを「文字切替」と文字ボタンで入力し、「保存」します。全体で128文字以内です。ユーザー情報、クエリ、フラグメントは使えません。URL は設定と履歴に残るため、パスにも鍵や個人情報を入力しないでください。「クリア」→「保存」で解除できます。

「デバッグログを送信」を押したとき、送信先が未設定なら通信せず、保存先と設定方法を表示します。自動送信はありません。証明書を検証し、HTTP 2xx で完了します。転送先には追従しません。10秒のタイムアウトや通信失敗時は画面にエラーが出ます。送信結果にかかわらずログは残り、同じボタンで再送できます。

既存の `oap_<uid>/data/yuorz_brake_indicator.log` に記録し、約256 KiBを超えると次の書き込み時に `.log.1` に退避します。現行と退避の2本で約512 KiBです。通常ログと容量を共有し、古い記録から上書きされます。送信範囲は退避分→現行分の順で、前回起動時の記録も含みます。専用の `BRAKE1` 行から定義済み項目だけを取り出し、通常ログ、VIN、鍵、個人情報、送信先設定、車両の電文全体は本文に含めません。

6信号の最新値を約200 msごとにまとめて記録します。初受信・購読切断、KombiIF の通知、BLS・DSC・XCC の値の変化、判定変化、描画更新などは間隔を待たず記録します。判定に影響しない短い AX の変化や同値の反復受信は間引かれます。

### 送信ペイロード

HTTPS POST、`Content-Type: application/json`、UTF-8。模擬値での送信例です。

```json
{
  "schema": 1,
  "app": "yuorz_brake_indicator",
  "version": "0.6.1",
  "records": [
    {
      "event": "decision", "atMs": 1234.5,
      "target": "map", "right": false, "ready": true, "preload": true,
      "targetState": "shown", "layerState": "loaded",
      "auto": true, "value": 1, "reason": "ACC減速推定", "requested": 1,
      "signals": {
        "BLS": {"received": true, "receivedAtMs": 1200, "raw": 17, "decoded": false},
        "DSC": {"received": true, "receivedAtMs": 1203, "raw": 16, "decoded": 0},
        "XCC": {"received": true, "receivedAtMs": 1210, "raw": 7, "decoded": true, "functionActive": 1},
        "AX": {"received": true, "receivedAtMs": 1234.2, "raw": 31900, "decoded": -1.2},
        "ODO": {"received": true, "receivedAtMs": 1201, "raw": 23817, "decoded": 23817},
        "CLOCK": {"received": true, "receivedAtMs": 1202, "raw": {"displayHour": 9, "displayMinute": 15}, "decoded": 33300}
      }
    },
    {"event": "frame", "atMs": 1235.1, "decidedAtMs": 1234.5, "value": 1},
    {
      "event": "layer", "atMs": 1240,
      "target": "map", "right": false, "ready": true, "preload": true,
      "targetState": "shown", "layerState": "shown", "reason": "target"
    }
  ]
}
```

- `schema` は整数、`app` と `version` は文字列、`records` はイベントの配列です。`event` は文字列、各 `Ms` 項目は単調時計のミリ秒数（小数あり）です。再起動をまたいだ差分には使えません。
- `decision` の `atMs` は判定直後です。`signals` の各オブジェクトは、受信済みかを示す `received`（真偽値）、最終受信時刻 `receivedAtMs`、生値 `raw`（数値、車載定義の列挙名、時計用オブジェクト）、換算値 `decoded` を持ちます。未受信・切断時は false と各値 null、受信済みでも欠損や変換不能の値は null です。期限切れでも最終値を残します。BLS・XCC の換算値は真偽値、DSC は整数0〜3、AX は m/s² の数値です。XCC の `functionActive` は真偽値、0、1、または null です。
- `ODO` は走行距離の生値と有効な km 値、`CLOCK` は最新通知の時分秒・状態・年月日のうち受信した数値項目と、換算した午前0時からの秒数です。時計の補正後も最新通知を記録します。追加表示オフでもログに距離・日時が含まれるため、送信先に注意してください。
- `auto` は推定設定（真偽値）、`value` は判定段階（0〜3、判定不能は null）、`reason` は「踏込」「ACC減速推定」「解放」「不一致」や信号の未受信・期限切れ・無効を示す文字列です。`requested` は描画要求中の段階（0は消灯、レイヤーなしは null）です。
- `decision` と描画通知（`target`、`layer`、`disconnected`、`refused`）には、`target`（map、panel、hud、または null）、右配置 `right`、接続済み `ready`、先読み対応 `preload`（各真偽値）、`targetState` と `layerState`（状態文字列、初期値は `-`）が入ります。描画通知の `atMs` は通知時刻、`reason` は理由文字列です。未定義の状態・理由は null にします。
- `frame` は画像をソケットに書き込んだ時刻 `atMs`、対応する判定時刻 `decidedAtMs`、送信段階 `value`（整数0〜3）です。例では AX 受信から判定まで 0.3 ms、判定から画像送信まで 0.6 ms です。初期の透明画像・点灯画像・追加表示の部分更新が同じ判定に対応する場合や、送信待ち中に画像が置き換わる場合があります。センサー側の遅れや実際に画面に出るまでの時間は測れません。

## 公開実装との比較と判定根拠

- [BimmerVision](https://github.com/Hexphase/BimmerVision/blob/main/recorder/files/oem-signals.js#L162-L176) と同様に Powertrain.InformationVehicleDrive.dummy2 の BLS 列挙値を車載定義から読み、VehicleStabilizationManagement.StabilizationManagement.statusBrakingDriver の6ビット値 16/24、17/25、19/27、23/31 を相対段階0〜3と解釈します。BLS オンと正段階が揃えば即時点灯します。100 ms の確認待ちは廃止し、短い一致でも点灯し得ます。片方だけの踏込では点灯しません。
- [Cluster+ の縦方向表示判定](https://github.com/chyiz/idrive7-cluster-plus/blob/main/apps/cluster_metrics/signals.js#L543-L605) は待機やリミッターも含みます。本アプリは TrafficSignDisplayControl.displayDriverAssistanceLongitudinal で車載列挙値 XCC_AKTIV と functionActive が共に有効な場合に限定します。[CDS2](https://github.com/chyiz/idrive7-cluster-plus/blob/main/apps/cluster_metrics/signals.js#L2951-L2955) の statusLongitudinalAccelerationMassCenter.longitudinalAccelerationCentreOfGravity を [Cluster+ の換算式](https://github.com/chyiz/idrive7-cluster-plus/blob/main/apps/cluster_metrics/app.json)（UInt16 × 0.002 − 65 m/s²、採用範囲は暫定で ±20 m/s²）で読みます。
- **ACC 減速は推測です。** [Brake Test](https://github.com/cauliflowermossgrape/idrive7-apps/blob/main/apps/brake_test/main.js#L148) の減速判定約0.1 g を参考に、制御中かつ −1.0 m/s² 以下なら赤丸＋1区画を表示します。ペダル判定とは独立した OR 条件で、両方成立時はペダル段階を優先します。XCC は ACC 専用とは限らず、勾配、エンジンブレーキ、通常クルーズでも誤検出し得ます。弱い制動や停止保持は見逃します。油圧・制動灯・ACC 作動の証明には使えません。
- 各経路の2入力とも受信から500 ms未満が条件です。無効・不一致・切断・期限切れの経路を除外し、もう一方も成立しなければ消灯します。受信時と50 ms周期で確認します。変化通知のみの場合は保持中も消えます。非表示から解放とは判断できません。
- [Cluster+ の油圧利用](https://github.com/chyiz/idrive7-cluster-plus/blob/main/apps/cluster_metrics/signals.js#L2123-L2136) には外部データまたは DSC 診断要求（0xDBE5/0xDB29）が必要です。G01 での対応と診断通信の負荷が不明なため採用せず、SOME/IP インスタンス1の6フィールドの購読だけを行います。車両の制御・書き込みは行いません。外部通信はユーザーが開始したペアリングとデバッグログ送信に限ります。

## 描画と純正表示への影響

「HUDに表示（メーターより優先）」がオンなら HUD だけに表示します。地図内外・左右の設定は HUD には適用しません。HUD をオフにすると「メーターに表示」がオンなら選択中のメーター位置に戻り、両方オフなら描画接続を閉じます。

[cluster-render の Arbitration](https://github.com/robertnisipeanu/idrive-apps/blob/main/native/cluster-render/README.md#arbitration) によると、iDrive 7 の target は map（中央）、panel（全体）、hud の3つだけです。panel 表示中は純正メディア欄（0x200）が退避します。運転支援ビュー（0x111）中は map が退避し、標準で終了後1500 ms待ちます。ACC 減速を検出しても見えない場合があります。

**map・panel とも純正表示との完全な共存はできません。** 1スロットに表示できるコンテンツは1つで、透明部分も含めてそのスロットの純正表示が置き換わります。右情報欄の消失もこの競合によると考えられますが、map で右欄まで消える正確な仕組みは未確定です。画像の位置や大きさでは競合を解消できず、実車でも全位置で右欄が消えたため、中央下などの選択肢は追加していません。

[bimmer-lab の Cluster Themes](https://github.com/bimmer-lab/apps/tree/HEAD/apps/cluster_themes) は panel 全体を描き、Vector では楽曲情報を自前で表示します。NamelsMissing の custom_cluster（`centre_media.js`）や [Cluster+](https://github.com/chyiz/idrive7-cluster-plus/blob/main/apps/cluster_metrics/overlay_renderer.js#L171-L229) も情報を自前で描画しており、純正右欄をそのまま残す方式ではありません。

**右欄を維持したい場合は HUD 装備車で HUD 表示を試せます。** HUD はメーター右欄とは別スロットで、純正ポップアップやリストの表示中は `yield: 1` で退避します。対象の G01 に HUD が装備されているか、右欄への実際の影響は未確認です。

ランプ単独の画像は全位置で48×16 pxです。座標は画像左上を示します。

| ターゲット | 左下（初期位置） | 右下 | HUD 固定位置 |
| --- | --- | --- | --- |
| map 0x100、1088×480、z=20 | (264,406) | (720,406) | — |
| panel 0x203、1920×720、z=12 | (34,668) | (1832,670) | — |
| hud 0x323/0x373、800×480、z=0 | — | — | (376,336) |
| hud 0x323/0x373、480×240（サイズ不明時も使用）、z=0 | — | — | (216,208) |

追加表示時は同じレイヤーをメーターで96×44 px、HUD で144×58 pxに広げます。左上は map 左 (240,378)・右 (696,378)、panel 左 (16,646)・右 (1816,646)、HUD 800×480 (360,294)・480×240 (168,166) です。

HUD サイズは接続時の `hello` の `targets` から読み取ります。800×480 では [Redline の実測値](https://github.com/cauliflowermossgrape/idrive7-apps/blob/main/apps/redline/hud.js) を参考に、ガラス可視域（およそ x=120〜680、y=120〜360）内で純正速度表示（x=116〜352、y=320〜368）の右に置きます。他のサイズでは下部中央に置き、サイズ不明時は800×480 の可視域にも収まる480×240 用の座標を使います。

表示設定がオンの間は画像レイヤーを保持します。[先読み対応](https://github.com/robertnisipeanu/idrive-apps/blob/main/native/cluster-render/PROTOCOL.md)なら preload を使います。ランプ単独では解放時に透明画像を送って visible をオフにし、純正表示へ枠を返します。透明画像だけでは枠を占有します。非排他、contend=false、guide_hold=false で純正地図との競合を避け、CarPlay のターンボックスを覆う案内枠の保持も要求しません。標準のフェード250 ms、panel の解放待ち3秒、先読み非対応時の再ロード、信号到着差などの遅れは残り得ます。

追加表示中は解放時にも同じ枠を使用し続けます。**純正右欄などの退避が続く可能性があります。** ブレーキ信号受信時は判定後すぐにランプ部分だけを更新し、消灯時はそこを透明に戻します。文字部分は表示内容の変化時と表示復帰時に更新します。HUD の yield と非排他設定は変えません。

元から PNG 圧縮はありません。透明と3段階の RGBA を起動時に作り、変化・表示復帰時に送信します。500 ms の定期再送は廃止しました。切断時は再送キャッシュからレイヤーを削除し、判定入力を破棄します。再接続時は透明画像から始めます。

## 未確認事項

**0.6.1 はペアリングと実サーバーへのログ送信を含め、実車での動作は未確認です。** 車載環境での URL 入力、通信権限、証明書検証、到達性、サーバーの受理結果は別途確認が必要です。

- KombiIF の通知可否・単位・時刻と日付の妥当性、スリープ中の経過時間、2行の視認性・干渉と追加表示中のランプ遅延。
- G01 のソフトウェア版における各インターフェースの公開、購読権限、列挙名、ビット配置、通知周期。変化時だけ通知される車両では踏み続けても表示が消えます。
- スイッチと運転者の操作との対応、Auto Hold・ACC・自動制動時の違い、相対段階の意味。制動灯の実点灯も保証できません。
- 対象車での Store インストール、SDK リンク、手動起動後のバックグラウンド継続、スリープ復帰、設定保持、日本語表示、ログ取得方法。
- 対象車の HUD 装備有無、HUD の実車動作、表示位置と視認性、右欄の維持、純正ポップアップ時の退避と復帰。
- 地図レイヤーの利用可否、全メーターモード・警告・ナビ・他アプリとの干渉。警告を検知して退避する機能はありません。

## 開発と構成

リポジトリ直下で実行します。Node.js と Python 3 を使用し、npm インストールや SDK の取得は不要です。

```sh
node test/check.js
python3 test/package.py
python3 vendor/mgu-kit/tools/build.py --omit-sdk yuorz_brake_indicator
```

最初の2つは模擬入力のテストと、Store に宣言したファイルだけで行うパッケージ検査です。最後のコマンドで Store 用の `dist/yuorz_brake_indicator@0.6.1.tgz` とローカル用の展開ツリー、`.mgu` が生成されます。車載の Node.js 8.16.2 と実機の renderer での動作検証は別途必要です。

- `mgu-repo.json` と `apps/yuorz_brake_indicator/app.json` に配布定義、信号、設定項目を記述しています。
- 同ディレクトリの `main.js` が起動、`controller.js` が購読と表示制御、`debug.js` が記録と送信データ生成、`settings.js` がペアリング、URL 編集と HTTPS 送信、`indicator.js` が判定とランプ描画、`trip.js` が距離と時計の処理、`trip_render.js` が2行の描画、`icon.png` がアプリアイコンです。
- `cluster_render_client.js` は [Redline のクライアント](https://github.com/cauliflowermossgrape/idrive7-apps/blob/main/apps/redline/cluster_render_client.js) に preload・yield 対応と画像送信通知を追加したものです。配布条件は同ディレクトリの `LICENSE` と `NOTICE` にあります。
- `vendor/mgu-kit/` は [mgu-kit](https://github.com/chyiz/mgu-kit/tree/65b97d7092d05bcf1df89eb02593696826238197) のビルドと実行に使う部分です。時計購読、汎用の車両メソッド呼び出し・書き込み・ポーリングを除き、購読先の切断通知を追加しました。BMW の `oap-sdk` はヘッドユニット側で供給されます。
