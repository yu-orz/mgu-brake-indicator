# ブレーキインジケータ

2022年後期型 BMW X3 G01 xDrive20d、iDrive 7 向けの試作アプリです。メーター中央の地図内にブレーキスイッチのランプと試験用の相対3段階バーを表示します。HUD、カメラ、サラウンドビューは使いません。

**対象車での動作と警告表示との干渉は未確認です。** 初回は手動起動で、表示・相対レベル・信号ログはすべてオフです。設定はアプリのデータ領域に保存されます。運転判断には純正表示を使用してください。走行中の設定やログ確認は避けてください。

## MGU Store に追加する

1. このツリーを GitHub のブランチに公開します。ルートの `mgu-repo.json`、`apps/`、`vendor/` が必要です。ローカルだけの変更は Store から取得できません。ビルド済みの `dist/` や BMW の SDK を登録する必要はありません。
2. MGU Store の Python ビルド環境と Cluster renderer（`cluster-render` 0.4.0 以上）を確認します。最低バージョンは Cluster+ の指定に合わせました。
3. Store の **Sources → Add source** に `yu-orz/mgu-brake-indicator` を入力します。フォークした場合は公開先に置き換えてください。**Branch** で手順1のブランチを選び、一覧を更新します。リリースの作成は不要です。
4. 「ブレーキインジケータ」0.1.0 を選んでインストールします。Store が再起動を求めた場合は停車状態で案内に従います。iDrive のアプリ一覧から起動します。

[Store のソース追加手順](https://github.com/robertnisipeanu/mgu-store#sources)と[ソースビルド仕様](https://github.com/robertnisipeanu/mgu-store/blob/main/docs/PUBLISHING.md#3-repo-tree)を参照しています。

## 停車中の初回確認

1. 平坦で安全な場所で停車し、P に入れ、パーキングブレーキをかけて車両が動かないことを確認します。メーター中央を地図表示にし、ほかの重畳アプリを停止して純正画面を確認します。
2. 「信号ログを記録（停車時用）」だけをオンにします。ペダルを離す、軽く踏む、少し深く踏む、数秒保持する、離す操作を数回繰り返します。操作後はログをオフにします。
3. アプリのデータ領域 `oap_<uid>/data/yuorz_brake_indicator.log` を確認します。端末上で読み取り可能なログ閲覧手段を使用してください。各候補のメンバー名、`raw`、`decoded` を最大毎秒5件ずつ記録します。ログは約256 KiBで1世代退避します。短い変化は記録されない場合があります。通常時も起動・エラーのログは残ります。
4. `dummy2` がペダル操作と一致して `false → true → false` になり、保持中も継続受信できる場合に限り「メーターに表示」をオンにします。踏み直して下表と照合してください。反応しないときは `no SOME/IP config`、`subscribe`、`enum unavailable`、`renderer` などのログを確認します。
5. `statusBrakingDriver` の段階が踏み込みに応じて再現性を持って増減する場合だけ、「相対レベルを表示（試験用）」をオンにします。段階が取れない場合はランプだけで確認します。
6. 停車中に確認可能なメーターモード、地図、案内、純正メッセージで表示位置を確認します。警告を故意に発生させる必要はありません。重なり、点灯残り、ちらつき、純正表示への影響があれば「メーターに表示」をオフにし、必要なら Store から削除します。安全な配置が確認できるまで走行時はオフにしてください。

| 表示 | 意味 |
| --- | --- |
| 灰色の輪と灰色のバー | スイッチがオフ |
| 水色の丸だけ | スイッチがオン。段階が無効、未取得、0、期限切れのいずれか |
| 水色の丸と水色の1〜3区画 | スイッチがオンで相対段階を受信 |
| 表示なし | 表示オフ、判定不能、信号途絶、描画不可など。ペダル解放とは判定できません |

## 信号と描画

アプリ用に生成された SOME/IP 定義を使い、両候補をインスタンス 1 で購読します。信号権限は購読のみ（`s`）です。車両値の設定、ECU 診断要求、制御、外部へのログ送信は行いません。通常の OAP 起動・画面管理、アプリ内設定とログの保存、ローカルの Cluster renderer への描画は行います。

- `de.bmw.powertrain.Powertrain.InformationVehicleDrive.dummy2` の列挙名 `BLS_MINUS_BETAETIGUNG` と `KEINE_BLS_MINUS_BETAETIGUNG` を使用します。数値は車載定義から解決します。未知の列挙値、定義欠落、1秒以上の無更新では全体を隠します。
- `de.bmw.chassis.VehicleStabilizationManagement.StabilizationManagement.statusBrakingDriver` は6ビットの UInt8 定義を確認します。16〜31 のうち下位3ビットが 0、1、3、7 の場合だけ順に 0〜3 と解釈します。500 ms 以上の無更新で段階を隠します。段階だけでランプを点灯させることはありません。
- この規則は [BimmerVision のデコーダー](https://github.com/Hexphase/BimmerVision/blob/main/recorder/files/oem-signals.js) に基づく仮説です。油圧（bar）、踏力、ペダル移動量、制動距離への換算はできません。[Cluster+ の信号処理](https://github.com/chyiz/idrive7-cluster-plus/blob/main/apps/cluster_metrics/signals.js)で使われる DSC 診断経由の油圧取得は採用していません。
- [Cluster+ の地図内描画](https://github.com/chyiz/idrive7-cluster-plus/blob/main/apps/cluster_metrics/overlay_renderer.js)の左側領域を参考に、`map` 内の (210, 396) に 112 × 26 px の透過画像を非排他で表示します。50 ms ごとに状態を判定し、変化時に描画します。全面や HUD への切り替えはありません。座標とタイムアウトはアプリ側の暫定値です。
- 日本語設定画面には iDrive の標準 RHMI フォントを使います。メーターは図形だけなので追加フォントは不要です。日本語が欠ける場合の RHMI フォント差し替え方法は未確認です。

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

最初の2つは模擬入力のテストと、Store に宣言したファイルだけで行うパッケージ検査です。最後のコマンドで Store 用の `dist/yuorz_brake_indicator@0.1.0.tgz` とローカル用の展開ツリー、`.mgu` が生成されます。車載の Node.js 8.16.2 と実機の renderer での動作検証は別途必要です。

- `mgu-repo.json` と `apps/yuorz_brake_indicator/app.json` に配布定義、信号、設定項目を記述しています。
- 同ディレクトリの `main.js` が起動、`controller.js` が購読と表示制御、`indicator.js` が判定と描画、`icon.png` がアプリアイコンです。
- `cluster_render_client.js` は [Redline のクライアント](https://github.com/cauliflowermossgrape/idrive7-apps/blob/main/apps/redline/cluster_render_client.js) です。配布条件は同ディレクトリの `LICENSE` と `NOTICE` にあります。
- `vendor/mgu-kit/` は [mgu-kit](https://github.com/chyiz/mgu-kit/tree/65b97d7092d05bcf1df89eb02593696826238197) のビルドと実行に使う部分です。時計購読、汎用の車両メソッド呼び出し・書き込み・ポーリングを除き、購読先の切断通知を追加しました。BMW の `oap-sdk` はヘッドユニット側で供給されます。
