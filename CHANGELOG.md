# Changelog

## [0.6.45](https://github.com/myronsi/messenger-front/compare/v0.6.43...v0.6.45) (2026-12-08)


### Features

* **e2ee:** ask accounts from before E2EE to turn on history protection (U1) ([#365](https://github.com/myronsi/messenger-front/issues/365)) ([7444089](https://github.com/myronsi/messenger-front/commit/74440892200d9359c743d81d88c3fe1c2a64ab8e))
* **e2ee:** delete older plain history, setup stop switch and plain-store check (F17, milestone 6) ([#348](https://github.com/myronsi/messenger-front/issues/348)) ([c93c2d7](https://github.com/myronsi/messenger-front/commit/c93c2d72fb1075c18a255e0acc2f22f03e884ce6))
* **e2ee:** encrypted groups on the web app (F9) ([#333](https://github.com/myronsi/messenger-front/issues/333)) ([3939b06](https://github.com/myronsi/messenger-front/commit/3939b06712d4c33315c57b5cfc13ae16caf08f12))
* **e2ee:** encrypted photos, albums and drawings in direct chats, franked media reports (F6b) ([#331](https://github.com/myronsi/messenger-front/issues/331)) ([ca3042c](https://github.com/myronsi/messenger-front/commit/ca3042ca09768f5f7a748e79c9c0340c0eaebddd))
* **e2ee:** encryption notice at the start of every encrypted chat (U2) ([#364](https://github.com/myronsi/messenger-front/issues/364)) ([6f75df9](https://github.com/myronsi/messenger-front/commit/6f75df952788fa8b1505063af52ff1996a541fd3))
* **e2ee:** forward messages in and out of encrypted chats (F13) ([#339](https://github.com/myronsi/messenger-front/issues/339)) ([0fe3945](https://github.com/myronsi/messenger-front/commit/0fe3945d13ca6fe12a1fedec91c8de571dd78942))
* **e2ee:** history bundles for new group members (F10, milestone 4) ([#346](https://github.com/myronsi/messenger-front/issues/346)) ([de18521](https://github.com/myronsi/messenger-front/commit/de185210ef9c1b72e930b36e862a82d31b11ebd8))
* **e2ee:** history protection at sign-up with one device-made recovery key (S1) ([#356](https://github.com/myronsi/messenger-front/issues/356)) ([ae33200](https://github.com/myronsi/messenger-front/commit/ae3320066d6c55fbe14645e795e5c77dbd19e576))
* **e2ee:** import history into encrypted chats with sealed messages, random sender keys and one room key (F16b) ([#342](https://github.com/myronsi/messenger-front/issues/342)) ([c52ec18](https://github.com/myronsi/messenger-front/commit/c52ec182922a4616dfc40591eced6e9f7ae707f2))
* **e2ee:** low-data mode and smaller video copies in encrypted chats (F8) ([#336](https://github.com/myronsi/messenger-front/issues/336)) ([49e3983](https://github.com/myronsi/messenger-front/commit/49e3983624a19e2faa2a4a96169b0635eec22a00))
* **e2ee:** new direct chats and requests start encrypted, first message through the normal send path (F16a) ([#338](https://github.com/myronsi/messenger-front/issues/338)) ([821a20e](https://github.com/myronsi/messenger-front/commit/821a20e54c2f076a223faa6f1b9114dfa23ef430))
* **e2ee:** passkey sign-in unlocks history in the same tap (S2) ([#357](https://github.com/myronsi/messenger-front/issues/357)) ([8694752](https://github.com/myronsi/messenger-front/commit/86947520317000a4981575d8f74d40bff05ff021))
* **e2ee:** password sign-in asks the other devices on its own (S3) ([#358](https://github.com/myronsi/messenger-front/issues/358)) ([ab99b12](https://github.com/myronsi/messenger-front/commit/ab99b12f60eb1b8e3f03fdb8d0e69d0e62d36af2))
* **e2ee:** phones scan first and desktops show their code first in device verification ([#385](https://github.com/myronsi/messenger-front/issues/385)) ([9f7f1be](https://github.com/myronsi/messenger-front/commit/9f7f1becbc1527c45cee88a63fcaf294f55aa080))
* **e2ee:** reactions, stickers, locations, contacts, pins and previews in encrypted chats (F12) ([#340](https://github.com/myronsi/messenger-front/issues/340)) ([f942bd1](https://github.com/myronsi/messenger-front/commit/f942bd1b87dba7a45ca4231ecdb1ff5d2635e5af))
* **e2ee:** read encrypted import names on a new device, import id on upload sessions (L124, L125) ([#355](https://github.com/myronsi/messenger-front/issues/355)) ([3781e1b](https://github.com/myronsi/messenger-front/commit/3781e1b79f4f8ef5d4976aecac3bb16ecca0ebfd))
* **e2ee:** sealed polls in encrypted chats (F14) ([#332](https://github.com/myronsi/messenger-front/issues/332)) ([7533f97](https://github.com/myronsi/messenger-front/commit/7533f97bc411c3fac120c55e13326667a3d392c6))
* **e2ee:** show decrypted messages at once after a refresh (U3) ([#366](https://github.com/myronsi/messenger-front/issues/366)) ([121954a](https://github.com/myronsi/messenger-front/commit/121954a08f46204f1ba39fbb9754e3622c585b2f))
* **e2ee:** stickers in encrypted chats only from the sealed content, packs loaded whole (U5) ([#368](https://github.com/myronsi/messenger-front/issues/368)) ([f666669](https://github.com/myronsi/messenger-front/commit/f66666996246a5c2b4c2f64d9f2c83261e3edcc4))
* **e2ee:** switch existing groups to encryption, setup path and limits (F11) ([#341](https://github.com/myronsi/messenger-front/issues/341)) ([b24ea4e](https://github.com/myronsi/messenger-front/commit/b24ea4e1835dea32e548abfd3eb2d2faa38541e9))
* **e2ee:** unconfirmed sender as a small icon next to the time, explanation on tap, hover or focus (U4) ([#369](https://github.com/myronsi/messenger-front/issues/369)) ([3e98e6d](https://github.com/myronsi/messenger-front/commit/3e98e6d01cd09fb63ae0dae8efaaae3daf99dcad))
* **e2ee:** unlock protected history with a passkey on the web (F19) ([#335](https://github.com/myronsi/messenger-front/issues/335)) ([59acad9](https://github.com/myronsi/messenger-front/commit/59acad92f0ea209e2e3431700588cd6bfdda56eb))
* **moderation:** report a pending message request from the Requests page, franked when encrypted (L114, L129) ([#350](https://github.com/myronsi/messenger-front/issues/350)) ([2823ddc](https://github.com/myronsi/messenger-front/commit/2823ddc1370775da86dbc086d928c671ca81bb4f))


### Bug Fixes

* **api:** keep a 204 as an empty 204 and read it to the end (L5, L79) ([#377](https://github.com/myronsi/messenger-front/issues/377)) ([60530b8](https://github.com/myronsi/messenger-front/commit/60530b8697ec9ee3369cf9919a006224ce99378c))
* **api:** send binary request bodies byte for byte through the v2 transport ([3602f25](https://github.com/myronsi/messenger-front/commit/3602f2507d62861f8534531749af60a29a218be4))
* **api:** send the build commit with the client version so logs tell builds apart (L20) ([#387](https://github.com/myronsi/messenger-front/issues/387)) ([d09d5f4](https://github.com/myronsi/messenger-front/commit/d09d5f41b1417d4ee88bc1de891ebfd299dc1f08))
* **chat-start:** resend after a mid-send encryption switch, retry the first message, show a plain fallback (L34, L113, L159) ([#379](https://github.com/myronsi/messenger-front/issues/379)) ([3783012](https://github.com/myronsi/messenger-front/commit/3783012cc8380ae82f17c84b5966a2f0c8472c6b))
* **e2ee-push:** wait for the crypto lock in a burst, poll questions, pinned push bundle, faster WASM load (L87, L89, L90, L96, L160) ([#382](https://github.com/myronsi/messenger-front/issues/382)) ([9ce5f28](https://github.com/myronsi/messenger-front/commit/9ce5f2804bc5b6509daca8fe56b922d82f927b01))
* **e2ee:** bind a sealed reaction to its message (L118) ([#343](https://github.com/myronsi/messenger-front/issues/343)) ([3286212](https://github.com/myronsi/messenger-front/commit/328621277b85f5b84bcccd0ff902ac7aed2ea230))
* **e2ee:** forward ids per send, shared downloads, reaction refusals, invitation hint only when needed, no forward while sending (L101, L110, L122, L157) ([#386](https://github.com/myronsi/messenger-front/issues/386)) ([b0ec1b5](https://github.com/myronsi/messenger-front/commit/b0ec1b5a31eb7f43409b5e0cb84f0ddfdf8c7638))
* **e2ee:** keep the sealed poll of a poll that arrives live (G14) ([#363](https://github.com/myronsi/messenger-front/issues/363)) ([4affec8](https://github.com/myronsi/messenger-front/commit/4affec8cf557a9bf035ccd0b95324909c9d0e514))
* **e2ee:** later-list batch 1 for the decrypted cache and history sharing (L85, L86, L149, L161, L163) ([#370](https://github.com/myronsi/messenger-front/issues/370)) ([fe26d81](https://github.com/myronsi/messenger-front/commit/fe26d81bbb479a01b62f2efdf90569b105906ade))
* **e2ee:** later-list batch 2 for the runtime, switch and key calls (L11, L98, L99, L100) ([#372](https://github.com/myronsi/messenger-front/issues/372)) ([b9d8d15](https://github.com/myronsi/messenger-front/commit/b9d8d1530b3ba30b0d45b71bcaa705ac9452d24d))
* **e2ee:** later-list batch 3 for setup again, recovery key check and canonical JSON (L138, L141, L146) ([#374](https://github.com/myronsi/messenger-front/issues/374)) ([524a14f](https://github.com/myronsi/messenger-front/commit/524a14fd645648f3697db62046de7b86765f80ba))
* **e2ee:** later-list batch 4 for import rotation, read load, offline join catch-up and replays after a reload (L57, L84, L130, L148) ([#376](https://github.com/myronsi/messenger-front/issues/376)) ([84cbe0d](https://github.com/myronsi/messenger-front/commit/84cbe0d911d3d43ee5e6aa8d45e7d52ee2d2a299))
* **e2ee:** pre-check request reports against the stored franking commitment and drop the sign-in passkey result on sign-out, cancel and setup again (L131, L139) ([#388](https://github.com/myronsi/messenger-front/issues/388)) ([8543a3f](https://github.com/myronsi/messenger-front/commit/8543a3fc0fe7c182a8023cc2073c5207cbc0385d))
* **e2ee:** report a message that cannot be verified, without its text (D14) ([#362](https://github.com/myronsi/messenger-front/issues/362)) ([07dcb77](https://github.com/myronsi/messenger-front/commit/07dcb7706ef180b29365f672b5ed38e6b421faab))
* **e2ee:** show "this device is verified" right after Yes and finish the key transfer in the background ([#381](https://github.com/myronsi/messenger-front/issues/381)) ([c7fc303](https://github.com/myronsi/messenger-front/commit/c7fc303389f2c3d7badaffaf51bca08fb455c81b))
* **e2ee:** sign-up recovery key must be saved before history setup starts (G4) ([#360](https://github.com/myronsi/messenger-front/issues/360)) ([9720c4e](https://github.com/myronsi/messenger-front/commit/9720c4ee7628c0ea781b92c913545ce86d5d1cfb))
* **e2ee:** split one-time key claims into chunks of 1,000 devices ([#347](https://github.com/myronsi/messenger-front/issues/347)) ([5cdd3cc](https://github.com/myronsi/messenger-front/commit/5cdd3ccfa5a0417ccc9009d119a9ecb1cdb6b41e))
* **e2ee:** verification later-list batch (L46, L47, L49, L50, L66, L67) ([#375](https://github.com/myronsi/messenger-front/issues/375)) ([45940c9](https://github.com/myronsi/messenger-front/commit/45940c9e902440af81e34cca8933c7e95f98ed5b))
* **e2ee:** wipe the decrypted cache when the offline sync starts over ([#367](https://github.com/myronsi/messenger-front/issues/367)) ([c4c9dd7](https://github.com/myronsi/messenger-front/commit/c4c9dd7ae748947345af10372834020d3c2147f2))
* **groups:** show who read or reacted by group member, not blank rows ([#373](https://github.com/myronsi/messenger-front/issues/373)) ([574d3f3](https://github.com/myronsi/messenger-front/commit/574d3f3ef58776d0696b777f2af320a3bde95663))


### Performance Improvements

* **e2ee:** gzip to-device bodies (−31 % bytes per share) ([#354](https://github.com/myronsi/messenger-front/issues/354)) ([a874059](https://github.com/myronsi/messenger-front/commit/a874059cbe50300f88956ac725696349356bfece))
* **e2ee:** send room key shares six at a time ([#351](https://github.com/myronsi/messenger-front/issues/351)) ([5ff5f26](https://github.com/myronsi/messenger-front/commit/5ff5f263a54d6b04d4d5b872641b9d86ad883a0d))

## [0.6.43](https://github.com/myronsi/messenger-front/compare/v0.6.42...v0.6.43) (2026-12-06)


### Features

* **e2ee:** decrypt encrypted pushes on the device (F5b) ([#330](https://github.com/myronsi/messenger-front/issues/330)) ([28559f5](https://github.com/myronsi/messenger-front/commit/28559f5a3c71951142d3e855c022e9dfbc3747bb))
* **e2ee:** encrypted text in direct chats (milestone 2, F3) ([#318](https://github.com/myronsi/messenger-front/issues/318)) ([0f6ad9d](https://github.com/myronsi/messenger-front/commit/0f6ad9d993843917c03d6ea922c4e3daeb9cec47))
* **e2ee:** encrypted voice messages, audio, videos and media lists (F7) ([#329](https://github.com/myronsi/messenger-front/issues/329)) ([d691428](https://github.com/myronsi/messenger-front/commit/d69142829014e62da38c9eb1394fb59967048e70))
* **e2ee:** franked reports of encrypted messages and replay guard (F5a) ([#328](https://github.com/myronsi/messenger-front/issues/328)) ([471c57e](https://github.com/myronsi/messenger-front/commit/471c57ee979791d7f99eec65f1c57cb97373556a))
* **e2ee:** search encrypted chats on the device (F15) ([#323](https://github.com/myronsi/messenger-front/issues/323)) ([7ff4ff4](https://github.com/myronsi/messenger-front/commit/7ff4ff4739dea2ae30e0fbe62c297bb750e9af43))
* **e2ee:** send and open encrypted files in direct chats (F6a) ([#325](https://github.com/myronsi/messenger-front/issues/325)) ([cc83a0e](https://github.com/myronsi/messenger-front/commit/cc83a0e7c12d4c56ae877d442da66abbd45503e2))
* **e2ee:** subresource integrity and release build hashes (milestone 6, F18) ([#326](https://github.com/myronsi/messenger-front/issues/326)) ([e0f0b92](https://github.com/myronsi/messenger-front/commit/e0f0b925e3b3745bcfdbbe9f540b7a056dd43299))
* **e2ee:** verify a new own device with a QR code (F4b) ([#324](https://github.com/myronsi/messenger-front/issues/324)) ([e020aec](https://github.com/myronsi/messenger-front/commit/e020aec785c0406f5b60c842699eb1bad70628b3))
* **e2ee:** verify new own devices and contacts with emoji, warn on changed keys (F4) ([#322](https://github.com/myronsi/messenger-front/issues/322)) ([8f991f6](https://github.com/myronsi/messenger-front/commit/8f991f63a437bb5835532f9ef6650f1abeb56121))


### Bug Fixes

* **e2ee:** start the crypto runtime when the session token arrives after a reload ([#316](https://github.com/myronsi/messenger-front/issues/316)) ([8dfbd7b](https://github.com/myronsi/messenger-front/commit/8dfbd7bca9579aaaf46b789cab307c05114686e2))

## [0.6.42](https://github.com/myronsi/messenger-front/compare/v0.6.41...v0.6.42) (2026-12-05)


### Features

* **e2ee:** crypto worker, history protection setup and session-limit sign-in ([#308](https://github.com/myronsi/messenger-front/issues/308)) ([8c91488](https://github.com/myronsi/messenger-front/commit/8c914881f899607da47b9c1c3e23b0ac69cc641a))
* **e2ee:** finish an interrupted history protection setup and keep local keys ([#311](https://github.com/myronsi/messenger-front/issues/311)) ([c7e361f](https://github.com/myronsi/messenger-front/commit/c7e361f67f37c7508667e20c5727282b2700788b))


### Bug Fixes

* **e2ee:** finish an interrupted setup without losing keys already under the new key ([#313](https://github.com/myronsi/messenger-front/issues/313)) ([23d1378](https://github.com/myronsi/messenger-front/commit/23d13785b96259b27fa5989e6cd1185a7c364c47))
* **e2ee:** stop on cross-signing import errors other than a key mismatch ([#314](https://github.com/myronsi/messenger-front/issues/314)) ([fd930ee](https://github.com/myronsi/messenger-front/commit/fd930ee93a9b2eafa92ff41f04f6621be388ca5a))

## [0.6.41](https://github.com/myronsi/messenger-front/compare/v0.6.40...v0.6.41) (2026-12-04)


### Features

* **channels:** 18+ and recommendation settings with an 18+ label ([#296](https://github.com/myronsi/messenger-front/issues/296)) ([98f5908](https://github.com/myronsi/messenger-front/commit/98f59083b794b74a0deeed369af6c40683fc490f))
* **channels:** apply merged poll counts in channels ([#300](https://github.com/myronsi/messenger-front/issues/300)) ([1738963](https://github.com/myronsi/messenger-front/commit/1738963d49572dd2559b26a521cbc3e49360252a))
* **channels:** category and tags editor, chips and Discover filters ([#295](https://github.com/myronsi/messenger-front/issues/295)) ([abd2961](https://github.com/myronsi/messenger-front/commit/abd29619cfeddc5a732dbde3a1852a7745d45613))
* **channels:** comments under channel posts, comment search and Discover ([#294](https://github.com/myronsi/messenger-front/issues/294)) ([fc8942b](https://github.com/myronsi/messenger-front/commit/fc8942b73d23b9910e010097bd8826ff2ca2985e))
* **channels:** create channels, read-only channel view for subscribers ([#289](https://github.com/myronsi/messenger-front/issues/289)) ([c323b21](https://github.com/myronsi/messenger-front/commit/c323b21786fea5a95e0628717a366dedb20145b3))
* **channels:** read a public channel before subscribing ([#298](https://github.com/myronsi/messenger-front/issues/298)) ([7397fdf](https://github.com/myronsi/messenger-front/commit/7397fdf89e2bea949f8119ce8162b3d3a5ea4ee6))
* **channels:** show moderation's channel actions ([#299](https://github.com/myronsi/messenger-front/issues/299)) ([d7cec2f](https://github.com/myronsi/messenger-front/commit/d7cec2f8597c7bf30c772358a7207a4b359b5f8e))
* **channels:** signed posts and posts shown as the channel ([#297](https://github.com/myronsi/messenger-front/issues/297)) ([eada8a4](https://github.com/myronsi/messenger-front/commit/eada8a4e842e1d091e1db19724a986db75c6f93b))
* **channels:** view counts and reaction counts without names ([#292](https://github.com/myronsi/messenger-front/issues/292)) ([2d445e7](https://github.com/myronsi/messenger-front/commit/2d445e7709a8c38e79845299c5118809d3292b21))

## [0.6.40](https://github.com/myronsi/messenger-front/compare/v0.6.39...v0.6.40) (2026-11-27)


### Features

* **import:** guard running imports against closing, sleeping and parallel runs ([#279](https://github.com/myronsi/messenger-front/issues/279)) ([1152a0b](https://github.com/myronsi/messenger-front/commit/1152a0b12aeb8ed98f9dd286715c38a4a95b5e82))
* **import:** real stickers, one upload per file and export edge cases ([#277](https://github.com/myronsi/messenger-front/issues/277)) ([ce1843a](https://github.com/myronsi/messenger-front/commit/ce1843af3e317e2ec1e3be943cbe0ffed75af15b))
* **import:** show the history import in the chat with its percent ([#281](https://github.com/myronsi/messenger-front/issues/281)) ([18e089c](https://github.com/myronsi/messenger-front/commit/18e089cb99a3b8a05e95a8ba141fa6ffbb6bdc5a))


### Bug Fixes

* **import:** name every sender while an import waits, show the percent with one decimal ([#282](https://github.com/myronsi/messenger-front/issues/282)) ([f5c93d2](https://github.com/myronsi/messenger-front/commit/f5c93d207f3fec5dec59033b7912ab79e563153a))
* **import:** wait and retry on rate limits and busy answers, never leak upload sessions ([#280](https://github.com/myronsi/messenger-front/issues/280)) ([e846294](https://github.com/myronsi/messenger-front/commit/e846294818e66e5ab5fd40edbd2f91a876408b7a))


### Performance Improvements

* **import:** prepare files up to three batches ahead within a 64 MB budget ([#285](https://github.com/myronsi/messenger-front/issues/285)) ([acb04c3](https://github.com/myronsi/messenger-front/commit/acb04c392fbcf25dd1de1da13661730fcd612984))
* **import:** send the import id with imported sticker uploads ([#284](https://github.com/myronsi/messenger-front/issues/284)) ([30bc81b](https://github.com/myronsi/messenger-front/commit/30bc81bcbbf8cf783fc73102d7caa16e68a039b9))
* **import:** upload three files at once and prepare the next batch while sending ([#283](https://github.com/myronsi/messenger-front/issues/283)) ([dce6121](https://github.com/myronsi/messenger-front/commit/dce612130b97da879b56589d5a454dbce2906af5))

## [0.6.39](https://github.com/myronsi/messenger-front/compare/v0.6.38...v0.6.39) (2026-11-26)


### Features

* **ui:** chat media gallery, viewer actions and settings redesigns ([#275](https://github.com/myronsi/messenger-front/issues/275)) ([d3598ad](https://github.com/myronsi/messenger-front/commit/d3598ade37d60adede1f56ea4ea42006510ed1c9))

## [0.6.38](https://github.com/myronsi/messenger-front/compare/v0.6.37...v0.6.38) (2026-11-26)


### Features

* **appearance:** sync appearance, chat backgrounds, recent emoji and playlists across devices ([#273](https://github.com/myronsi/messenger-front/issues/273)) ([c556777](https://github.com/myronsi/messenger-front/commit/c5567770c1ff2e931ff1778cac71961b14223e80))

## [0.6.37](https://github.com/myronsi/messenger-front/compare/v0.6.36...v0.6.37) (2026-11-26)


### Features

* **calls:** end-to-end encrypted camera and screen sharing ([#272](https://github.com/myronsi/messenger-front/issues/272)) ([870021a](https://github.com/myronsi/messenger-front/commit/870021aaf3a8eb718b085fc62a925820e99167a2))
* **calls:** redesign the call screen and make the minimized call square ([#270](https://github.com/myronsi/messenger-front/issues/270)) ([42239dd](https://github.com/myronsi/messenger-front/commit/42239ddb8fad911ad314e92a4abb8fd422cba6b2))


### Bug Fixes

* **chat-import:** allow imports of up to 500,000 messages ([#271](https://github.com/myronsi/messenger-front/issues/271)) ([9a75f78](https://github.com/myronsi/messenger-front/commit/9a75f78f7fa583e5cab051fbbd88ec3452d0a655))
* **chat:** keep the view on a search result in long chats ([#268](https://github.com/myronsi/messenger-front/issues/268)) ([6d4fb7b](https://github.com/myronsi/messenger-front/commit/6d4fb7b50a5dbd7c68eb55e43a96cdd677a21822))

## [0.6.36](https://github.com/myronsi/messenger-front/compare/v0.6.35...v0.6.36) (2026-11-25)


### Features

* import chat history from Telegram exports ([#263](https://github.com/myronsi/messenger-front/issues/263)) ([ba7e3c9](https://github.com/myronsi/messenger-front/commit/ba7e3c9ce37ff2851646b5cc8d1ec0811d6707c2))
* polls, contact cards, static locations, video stickers and group system lines ([#265](https://github.com/myronsi/messenger-front/issues/265)) ([f6ba6d6](https://github.com/myronsi/messenger-front/commit/f6ba6d6932eea8435efa6c399055abd6e2e16826))
* smooth long chats, avatar placeholders, logout cleanup and a new poll composer ([#267](https://github.com/myronsi/messenger-front/issues/267)) ([0628773](https://github.com/myronsi/messenger-front/commit/0628773f55762cd24592c7a64e778c2b7eef6989))


### Bug Fixes

* keep the outer window open when a nested window of the same kind opens ([#261](https://github.com/myronsi/messenger-front/issues/261)) ([cd4c1aa](https://github.com/myronsi/messenger-front/commit/cd4c1aa6a6d1e30adc56e9717b8eeee55be8fc0d))

## [0.6.35](https://github.com/myronsi/messenger-front/compare/v0.6.34...v0.6.35) (2026-11-24)


### Bug Fixes

* precompress assets after they are written and rename the chunks once ([#259](https://github.com/myronsi/messenger-front/issues/259)) ([43da218](https://github.com/myronsi/messenger-front/commit/43da218b039c63e7b24210b6f7a93a1d67b8b0ea))

## [0.6.34](https://github.com/myronsi/messenger-front/compare/v0.6.33...v0.6.34) (2026-11-24)


### Features

* encrypted offline database and global search ([#256](https://github.com/myronsi/messenger-front/issues/256)) ([7b243f9](https://github.com/myronsi/messenger-front/commit/7b243f9de58d328b55ddc358f07e9de3eb75ba66))


### Performance Improvements

* update the chat list from events, load one language, precompress assets ([#258](https://github.com/myronsi/messenger-front/issues/258)) ([4872509](https://github.com/myronsi/messenger-front/commit/487250966230a77e751467e6af09d9be3c9c0c27))

## [0.6.33](https://github.com/myronsi/messenger-front/compare/v0.6.32...v0.6.33) (2026-11-22)


### Features

* **auth:** device-bound sessions and in-memory access token ([#252](https://github.com/myronsi/messenger-front/issues/252)) ([8bd6d08](https://github.com/myronsi/messenger-front/commit/8bd6d085cc6a5611e2e0a8997755f95383e848fb))
* chat UX overhaul, pinned redesign, forward screen and window rule ([#254](https://github.com/myronsi/messenger-front/issues/254)) ([7ab8033](https://github.com/myronsi/messenger-front/commit/7ab8033a272a86cf99271d7dac48bb7573c1e246))

## [0.6.32](https://github.com/myronsi/messenger-front/compare/v0.6.31...v0.6.32) (2026-11-21)


### Features

* **pins:** pin messages for yourself or for everyone ([#250](https://github.com/myronsi/messenger-front/issues/250)) ([19daf21](https://github.com/myronsi/messenger-front/commit/19daf214a49380f1932cbcb004d04bd7b31be386))

## [0.6.31](https://github.com/myronsi/messenger-front/compare/v0.6.30...v0.6.31) (2026-11-21)


### Features

* **chat:** one window for delete, clear, block and report, undo, and a group edit page ([#248](https://github.com/myronsi/messenger-front/issues/248)) ([d89b16c](https://github.com/myronsi/messenger-front/commit/d89b16ca7b47752018ae6d3d72369fd2013fbd2b))
* **sharing:** profile and group links, public pages, invite links and mentions ([#246](https://github.com/myronsi/messenger-front/issues/246)) ([d3da81e](https://github.com/myronsi/messenger-front/commit/d3da81e5ab94fbd719702eca9681018bdd9d1e6d))

## [0.6.30](https://github.com/myronsi/messenger-front/compare/v0.6.29...v0.6.30) (2026-11-20)


### Features

* **chat:** calmer menus, loading states, link cards and report flows ([#245](https://github.com/myronsi/messenger-front/issues/245)) ([f93aaef](https://github.com/myronsi/messenger-front/commit/f93aaefa541b9d6f1b2876b212022a4704a968f6))
* **notifications:** pictures, no title counter, ten stacked messages ([#243](https://github.com/myronsi/messenger-front/issues/243)) ([bbb6376](https://github.com/myronsi/messenger-front/commit/bbb6376f5db913982392494cba12984578d06a18))

## [0.6.29](https://github.com/myronsi/messenger-front/compare/v0.6.28...v0.6.29) (2026-11-20)


### Bug Fixes

* **notifications:** localized content, group layout and badged photo icon ([#241](https://github.com/myronsi/messenger-front/issues/241)) ([24377de](https://github.com/myronsi/messenger-front/commit/24377deb4b316cf557f727053f80ac0208e5fd7d))

## [0.6.28](https://github.com/myronsi/messenger-front/compare/v0.6.27...v0.6.28) (2026-11-19)


### Features

* **legal:** send the accepted terms version and age confirmation at sign-up ([#239](https://github.com/myronsi/messenger-front/issues/239)) ([d6faa78](https://github.com/myronsi/messenger-front/commit/d6faa7844cdf2a47f530134fd5f2d55f641868bb))

## [0.6.27](https://github.com/myronsi/messenger-front/compare/v0.6.26...v0.6.27) (2026-11-19)


### Features

* **legal:** link the help site and legal pages, confirm age and terms at sign-up ([#237](https://github.com/myronsi/messenger-front/issues/237)) ([ebafd59](https://github.com/myronsi/messenger-front/commit/ebafd5935e21d8191d5d9c5d8ece25fd3dad07dd))

## [0.6.26](https://github.com/myronsi/messenger-front/compare/v0.6.25...v0.6.26) (2026-11-19)


### Features

* **moderation:** report messages and groups, show messages removed by moderation ([#236](https://github.com/myronsi/messenger-front/issues/236)) ([96afec2](https://github.com/myronsi/messenger-front/commit/96afec25d53e1bb74dcac76dabd26bc83b54b3cb))
* **moderation:** request a review by a person on the account status page ([#234](https://github.com/myronsi/messenger-front/issues/234)) ([627a2f6](https://github.com/myronsi/messenger-front/commit/627a2f6327a8356296aecdc21a5c74b07bc3b150))
* **moderation:** show staff decisions and report outcomes ([#235](https://github.com/myronsi/messenger-front/issues/235)) ([16c38b3](https://github.com/myronsi/messenger-front/commit/16c38b3e450f691d6c9b2118e97d52c10584312d))


### Bug Fixes

* **groups:** stop promising a data export and match group limits to the server ([#232](https://github.com/myronsi/messenger-front/issues/232)) ([c685c7b](https://github.com/myronsi/messenger-front/commit/c685c7be15cdad9ccd37b435c26296d997643c18))

## [0.6.25](https://github.com/myronsi/messenger-front/compare/v0.6.24...v0.6.25) (2026-11-18)


### Features

* **chats:** Requests folder for chats from strangers ([#226](https://github.com/myronsi/messenger-front/issues/226)) ([f09945a](https://github.com/myronsi/messenger-front/commit/f09945ac0b0acbf8068650c00fe99110e39676b6))
* **media:** stream video and music, display copies, placeholders, smaller stickers, emoji and avatars, WebP compression and resumable uploads ([#223](https://github.com/myronsi/messenger-front/issues/223)) ([75a77ed](https://github.com/myronsi/messenger-front/commit/75a77eda1368f2d9f47ffed29725f03f6a5b1e78))
* **moderation:** report users, account status page and one restriction toast ([#229](https://github.com/myronsi/messenger-front/issues/229)) ([71fafd1](https://github.com/myronsi/messenger-front/commit/71fafd1162d3b6e2e68d4aed3d6969dff97c2981))
* **privacy:** three options per setting, who can call me, direct messages from nobody ([#225](https://github.com/myronsi/messenger-front/issues/225)) ([4a45b03](https://github.com/myronsi/messenger-front/commit/4a45b03f2abadc2abdd91e7dd33d13840fa7189e))
* **privacy:** voice and video, forwarded messages settings and a composer that knows the peer's choice ([#228](https://github.com/myronsi/messenger-front/issues/228)) ([c9d1109](https://github.com/myronsi/messenger-front/commit/c9d110962538cd44205438fe4606f037ab3186f0))
* **ui:** instant settings and profiles, faster songs, one stickers and emoji window, back button and motion for windows ([#231](https://github.com/myronsi/messenger-front/issues/231)) ([0f1a467](https://github.com/myronsi/messenger-front/commit/0f1a467b10f124c6e61fe65028c159916ea0b9d7))

## [0.6.24](https://github.com/myronsi/messenger-front/compare/v0.6.23...v0.6.24) (2026-11-17)


### Features

* **ui:** reactions rework, personalization, in-app player and profile polish ([#220](https://github.com/myronsi/messenger-front/issues/220)) ([19400fc](https://github.com/myronsi/messenger-front/commit/19400fc2d8b9efee245d0f51db7c56ea9e9fcd6f))

## [0.6.23](https://github.com/myronsi/messenger-front/compare/v0.6.22...v0.6.23) (2026-11-16)


### Features

* **emoji:** custom emoji in messages, reactions, names and the picker ([#217](https://github.com/myronsi/messenger-front/issues/217)) ([6c15b71](https://github.com/myronsi/messenger-front/commit/6c15b7120e97a0ecfdb666a8dccad3e75d30ca33))

## [0.6.22](https://github.com/myronsi/messenger-front/compare/v0.6.21...v0.6.22) (2026-11-16)


### Features

* **profile:** connected accounts settings page and profile chips ([#216](https://github.com/myronsi/messenger-front/issues/216)) ([2458f04](https://github.com/myronsi/messenger-front/commit/2458f0422dad74e6f5240ca84551d6a2f08fa221))

## [0.6.21](https://github.com/myronsi/messenger-front/compare/v0.6.20...v0.6.21) (2026-11-16)


### Features

* **profiles:** pronouns, birthdays, profile music and backgrounds ([#215](https://github.com/myronsi/messenger-front/issues/215)) ([601e82e](https://github.com/myronsi/messenger-front/commit/601e82e3359dfe0a41e1551c7c1a8bae3d34432a))


### Performance Improvements

* **test:** add test:fast and cache eslint results ([#212](https://github.com/myronsi/messenger-front/issues/212)) ([39e1ba0](https://github.com/myronsi/messenger-front/commit/39e1ba02ac7f109a811b8aa22a444f1d5dc2d7d1))

## [0.6.20](https://github.com/myronsi/messenger-front/compare/v0.6.19...v0.6.20) (2026-11-14)


### Features

* **app:** main navigation, own profile tab, shared audio player and chat list polish ([#210](https://github.com/myronsi/messenger-front/issues/210)) ([3058ad3](https://github.com/myronsi/messenger-front/commit/3058ad35048b02ecf22b53830e807df0290ecb69))
* **cache:** keep profiles and sticker packs offline and update profiles live ([#208](https://github.com/myronsi/messenger-front/issues/208)) ([478cb12](https://github.com/myronsi/messenger-front/commit/478cb122832c077e5b7e2d6398ae5b1a6aaecde7))
* **chat:** archived chats, drag to reorder pinned chats and Saved Messages ([#206](https://github.com/myronsi/messenger-front/issues/206)) ([6177285](https://github.com/myronsi/messenger-front/commit/6177285dc6fa884b6b14ff0a55c49ca8abbd1da8))
* **chat:** delete a chat for me or both and clear history ([#207](https://github.com/myronsi/messenger-front/issues/207)) ([9984ff6](https://github.com/myronsi/messenger-front/commit/9984ff622537ffd964c989e3197ca5806feca4b7))
* **chat:** select all, copy selected messages and a search button in the sticker picker ([#203](https://github.com/myronsi/messenger-front/issues/203)) ([2af9a16](https://github.com/myronsi/messenger-front/commit/2af9a16c0b84996404317dcb71128a8bf3f13428))
* **chat:** sticker and upload statuses and a separate last seen setting ([#205](https://github.com/myronsi/messenger-front/issues/205)) ([5c97afc](https://github.com/myronsi/messenger-front/commit/5c97afc45dcb2cea5a8c9f0f2605d7b24dcf4ca6))
* **profiles:** playful design D for user and group profiles ([#209](https://github.com/myronsi/messenger-front/issues/209)) ([cdb700f](https://github.com/myronsi/messenger-front/commit/cdb700f42766f60f3995ea878afe3d388e46b2f8))

## [0.6.19](https://github.com/myronsi/messenger-front/compare/v0.6.18...v0.6.19) (2026-11-12)


### Features

* **chat:** files tab and failed sends kept on the server ([#201](https://github.com/myronsi/messenger-front/issues/201)) ([dfeba3b](https://github.com/myronsi/messenger-front/commit/dfeba3b9d1cae21d1ca21f31624cc3c222c1ad96))
* **chat:** keep unsent messages, show drafts in the chat list and open chats at once ([#198](https://github.com/myronsi/messenger-front/issues/198)) ([936f13c](https://github.com/myronsi/messenger-front/commit/936f13ca0361fec78730dfa11108dd979cf5ac7d))
* **offline:** read saved chats without error windows while offline ([#202](https://github.com/myronsi/messenger-front/issues/202)) ([04ce4a8](https://github.com/myronsi/messenger-front/commit/04ce4a84cb45193dd9d81cf943db1f135a9698ca))


### Bug Fixes

* **chat:** second staging UX round: empty files, group picker, search results list ([#200](https://github.com/myronsi/messenger-front/issues/200)) ([6f33c78](https://github.com/myronsi/messenger-front/commit/6f33c78feca4f1ad39f71c814c42fd6253676c3f))
* **chat:** smooth scrolling, keyboard and sticker switching, and media viewer polish ([#196](https://github.com/myronsi/messenger-front/issues/196)) ([c7f0477](https://github.com/myronsi/messenger-front/commit/c7f0477f67a83175bae847a5aed1c34a999d20ef))
* **chat:** staging UX findings, download progress and reply/edit drafts ([#199](https://github.com/myronsi/messenger-front/issues/199)) ([7f874a8](https://github.com/myronsi/messenger-front/commit/7f874a880c364537b4b52a52a559005cb62e69c5))

## [0.6.18](https://github.com/myronsi/messenger-front/compare/v0.6.17...v0.6.18) (2026-11-11)


### Features

* **chat:** keep drafts, stack the message menus and dock the emoji panel on mobile ([#191](https://github.com/myronsi/messenger-front/issues/191)) ([8fb19c3](https://github.com/myronsi/messenger-front/commit/8fb19c3eea4118daabdba9d662ce37f026140b11))
* **chat:** read the unread anchor from the chat list ([#189](https://github.com/myronsi/messenger-front/issues/189)) ([2e035fa](https://github.com/myronsi/messenger-front/commit/2e035fa970f5d09c2668c2c19afaf71f1ddde262))
* **i18n:** add German ([#188](https://github.com/myronsi/messenger-front/issues/188)) ([cfba50e](https://github.com/myronsi/messenger-front/commit/cfba50e2e989b2d9f0a9a24a0f64dc1a98de65a9))
* **stickers:** sticker panel, sticker messages and user-made packs ([#182](https://github.com/myronsi/messenger-front/issues/182)) ([3fdbf37](https://github.com/myronsi/messenger-front/commit/3fdbf370b1e8e676e78829233d9395b55390d138))
* **ui:** redesign stickers, improve drawing and chat details ([#194](https://github.com/myronsi/messenger-front/issues/194)) ([09d93b1](https://github.com/myronsi/messenger-front/commit/09d93b10d89f1962f90461d35a39d4aaa16d6574))


### Bug Fixes

* **api:** remove duplicate startup requests and speed up the first message ([#187](https://github.com/myronsi/messenger-front/issues/187)) ([3356a88](https://github.com/myronsi/messenger-front/commit/3356a88957126c9d8a54f37f8380e93151a9233e))
* **chat:** keep the typed draft when starting a reply ([#190](https://github.com/myronsi/messenger-front/issues/190)) ([a65ed95](https://github.com/myronsi/messenger-front/commit/a65ed951c6ccdd17cb57235874b72cf980d76221))
* **chat:** open a reloaded chat at the bottom without scrolling ([#193](https://github.com/myronsi/messenger-front/issues/193)) ([1739f4b](https://github.com/myronsi/messenger-front/commit/1739f4b782748d8ecd0da7f7c409102200b4e114))
* **media:** mixed attachments, inline audio, upload progress and file sizes ([#185](https://github.com/myronsi/messenger-front/issues/185)) ([c50defe](https://github.com/myronsi/messenger-front/commit/c50defe82dc3392725e9cfe90f00d101cf3199c9))
* **ux:** recovery key copy, browser language, sending state and clearer menus ([#184](https://github.com/myronsi/messenger-front/issues/184)) ([fba4e06](https://github.com/myronsi/messenger-front/commit/fba4e061e6f606d5526c185a45f53353d3a7ea43))


### Performance Improvements

* **chat:** cut the bubble width measuring that freezes long chats ([#192](https://github.com/myronsi/messenger-front/issues/192)) ([60988e2](https://github.com/myronsi/messenger-front/commit/60988e2e9d05b3014112c541a0d6c4088f3148a2))
* **chat:** smoother message list and typing in large chats ([#186](https://github.com/myronsi/messenger-front/issues/186)) ([b191a03](https://github.com/myronsi/messenger-front/commit/b191a03ae940e642a5c787ca5f6f543c0bab979e))

## [0.6.17](https://github.com/myronsi/messenger-front/compare/v0.6.16...v0.6.17) (2026-11-10)


### Features

* **chat:** typing status with a three-dot bubble, chat list status and a privacy switch ([#180](https://github.com/myronsi/messenger-front/issues/180)) ([d488d72](https://github.com/myronsi/messenger-front/commit/d488d7214351d932b4aead5be0a07969bd769753))

## [0.6.16](https://github.com/myronsi/messenger-front/compare/v0.6.15...v0.6.16) (2026-11-09)


### Features

* **media:** draw on images and pre-listen voice messages ([#178](https://github.com/myronsi/messenger-front/issues/178)) ([472c259](https://github.com/myronsi/messenger-front/commit/472c259020b42f7cc18ad5dcac3b40640f4ebb66))

## [0.6.15](https://github.com/myronsi/messenger-front/compare/v0.6.14...v0.6.15) (2026-11-09)


### Bug Fixes

* **api:** pin released contract 2.1.0-alpha.17 ([#176](https://github.com/myronsi/messenger-front/issues/176)) ([eb28819](https://github.com/myronsi/messenger-front/commit/eb28819fa0ae15e271e18c61bceca6371ddf385b))

## [0.6.14](https://github.com/myronsi/messenger-front/compare/v0.6.13...v0.6.14) (2026-11-09)


### Features

* **media:** treat videos like photos in chats, albums and the viewer ([#174](https://github.com/myronsi/messenger-front/issues/174)) ([cb068a7](https://github.com/myronsi/messenger-front/commit/cb068a727b77acf7f24957917010b5ff3ea18476))

## [0.6.13](https://github.com/myronsi/messenger-front/compare/v0.6.12...v0.6.13) (2026-11-09)


### Features

* **appearance:** dark theme, appearance settings and reworked sign-in pages ([#164](https://github.com/myronsi/messenger-front/issues/164)) ([c4c1ca2](https://github.com/myronsi/messenger-front/commit/c4c1ca2ea4c79f269694c6791f6ffe21a23e4246))
* **i18n:** add Spanish and plan the community translation platform ([#166](https://github.com/myronsi/messenger-front/issues/166)) ([1813018](https://github.com/myronsi/messenger-front/commit/18130183f0462892a03d741aa1973e0ec00936c6))


### Bug Fixes

* address staging usability audit findings ([#170](https://github.com/myronsi/messenger-front/issues/170)) ([1cf9034](https://github.com/myronsi/messenger-front/commit/1cf903480efcdf180f9633973244f76c4cd3bf6b))
* **i18n:** correct "Info" label ([#168](https://github.com/myronsi/messenger-front/issues/168)) ([b87e81d](https://github.com/myronsi/messenger-front/commit/b87e81d34cb1d89c6fb554121b371f4f568ac7f6))
* improve onboarding, search, and settings usability ([#169](https://github.com/myronsi/messenger-front/issues/169)) ([07183b6](https://github.com/myronsi/messenger-front/commit/07183b6d1074456cbe36b8e75e1a592b210adff4))
* responsive update reload button and translated last seen ([#167](https://github.com/myronsi/messenger-front/issues/167)) ([6f76287](https://github.com/myronsi/messenger-front/commit/6f7628737b4dc3c3c4f0ae582d76153886333760))


### Performance Improvements

* speed up Messenger startup and chat loading ([#171](https://github.com/myronsi/messenger-front/issues/171)) ([8766e3b](https://github.com/myronsi/messenger-front/commit/8766e3b43f9ec4ada2eb08fb70c40419fe22d240))

## [0.6.12](https://github.com/myronsi/messenger-front/compare/v0.6.11...v0.6.12) (2026-11-08)


### Features

* **calls:** full-screen call view with a draggable minimized bubble ([#159](https://github.com/myronsi/messenger-front/issues/159)) ([44083fc](https://github.com/myronsi/messenger-front/commit/44083fc98b0343e296ec286618d7f56d8ce4e9b4))
* **recovery:** approve device recovery with a passkey or an older session ([#158](https://github.com/myronsi/messenger-front/issues/158)) ([0f126b8](https://github.com/myronsi/messenger-front/commit/0f126b87cdff047cf9ba2ea9a23a6b304acc861a))
* **settings:** desktop settings pane, profile hero and group role history page ([#160](https://github.com/myronsi/messenger-front/issues/160)) ([f65cafa](https://github.com/myronsi/messenger-front/commit/f65cafaa6ee566781b7081a5b35ff5d40af48b62))


### Bug Fixes

* **e2e:** run smoke against backend 1.10 and skip call tests before extra sign-ups ([#163](https://github.com/myronsi/messenger-front/issues/163)) ([cd6df06](https://github.com/myronsi/messenger-front/commit/cd6df06f20dd54fbab95e0baac9e36c33b62f9c2))

## [0.6.11](https://github.com/myronsi/messenger-front/compare/v0.6.10...v0.6.11) (2026-11-07)


### Features

* **calls:** end-to-end encrypted audio calls ([#153](https://github.com/myronsi/messenger-front/issues/153)) ([9183e4d](https://github.com/myronsi/messenger-front/commit/9183e4d80d9507d90162ff59bd2fdd0f792dfca3))

## [0.6.10](https://github.com/myronsi/messenger-front/compare/v0.6.9...v0.6.10) (2026-11-06)


### Features

* **security:** recovery, passkeys, QR sign-in and redesigned security pages ([#150](https://github.com/myronsi/messenger-front/issues/150)) ([6fb3e12](https://github.com/myronsi/messenger-front/commit/6fb3e122fb3d9765b29971a2ba3724cc437d34f1))

## [0.6.9](https://github.com/myronsi/messenger-front/compare/v0.6.8...v0.6.9) (2026-11-05)


### Features

* mobile chat polish, header search, link previews and group logs ([#148](https://github.com/myronsi/messenger-front/issues/148)) ([0924212](https://github.com/myronsi/messenger-front/commit/0924212945bd0f7db3b33940224abe7473c8e91a))

## [0.6.8](https://github.com/myronsi/messenger-front/compare/v0.6.7...v0.6.8) (2026-11-05)


### Features

* improve mobile chat, profiles and desktop navigation ([#147](https://github.com/myronsi/messenger-front/issues/147)) ([b1db6ea](https://github.com/myronsi/messenger-front/commit/b1db6ea90c7cc2760dc0e3a91ea3084ba1d57e75))
* **media:** shared media cache, instant viewer and no flashing avatars ([#146](https://github.com/myronsi/messenger-front/issues/146)) ([3d40f3f](https://github.com/myronsi/messenger-front/commit/3d40f3ff82fe80302fd49493bb1ce9b24734a0e0))


### Bug Fixes

* deploy frontend main to staging automatically ([#141](https://github.com/myronsi/messenger-front/issues/141)) ([893cd4a](https://github.com/myronsi/messenger-front/commit/893cd4aa86b89d7681b7573c44ef06825438a1e6))
* **docs:** update help for the completed Go migration ([#143](https://github.com/myronsi/messenger-front/issues/143)) ([a0a2ece](https://github.com/myronsi/messenger-front/commit/a0a2ece911b8a0763863e64903bfe060400b0f29))
* review findings for auth, media, resend, CI and security headers ([#145](https://github.com/myronsi/messenger-front/issues/145)) ([9d26083](https://github.com/myronsi/messenger-front/commit/9d260831c633bea3c0190d05605ba056fb9bd9b1))
* use Go backend exclusively for development and CI ([#139](https://github.com/myronsi/messenger-front/issues/139)) ([f9e2f81](https://github.com/myronsi/messenger-front/commit/f9e2f8191a69e3503c1bfd57329ba373c43c54df))

## [0.6.7](https://github.com/myronsi/messenger-front/compare/v0.6.6...v0.6.7) (2026-11-03)


### Features

* **chat:** multi-select, swipe to reply, reply previews and a new privacy page ([#137](https://github.com/myronsi/messenger-front/issues/137)) ([1cb6fd8](https://github.com/myronsi/messenger-front/commit/1cb6fd8f6c8fdd4c275a80c648fc7b12df7369f2))


### Bug Fixes

* pin the released contract 2.1.0-alpha.9 and save privacy exceptions fail-closed ([#138](https://github.com/myronsi/messenger-front/issues/138)) ([a9c9c8f](https://github.com/myronsi/messenger-front/commit/a9c9c8f5fe8e6b1bf5c694c82884cc3d7dc71e0f))
* **update:** show the update banner only for a new deploy and remember Later ([#135](https://github.com/myronsi/messenger-front/issues/135)) ([579dd67](https://github.com/myronsi/messenger-front/commit/579dd6754664a6473bc0018e2a12f8dc152129a0))

## [0.6.6](https://github.com/myronsi/messenger-front/compare/v0.6.5...v0.6.6) (2026-11-03)


### Features

* **chat:** calmer mobile taps, hold-to-record voice, nicer voice messages and replies ([#134](https://github.com/myronsi/messenger-front/issues/134)) ([ae777fa](https://github.com/myronsi/messenger-front/commit/ae777fa54c6d4d74002fb3762ea665b09a95f228))
* **chat:** remove a file's caption by emptying it while editing ([#132](https://github.com/myronsi/messenger-front/issues/132)) ([814a430](https://github.com/myronsi/messenger-front/commit/814a430eaf83d17ccc4a5f60e8249059295ce377))
* **notifications:** sender photo, stacked messages, Reply and Mark as read ([#130](https://github.com/myronsi/messenger-front/issues/130)) ([1823cf9](https://github.com/myronsi/messenger-front/commit/1823cf99236789095bd7e7f52e8a8d90ec4b0d5e))


### Bug Fixes

* **auth:** only log out when the server rejects the session ([#129](https://github.com/myronsi/messenger-front/issues/129)) ([ce13fa7](https://github.com/myronsi/messenger-front/commit/ce13fa79f3a5e52236fa5a60f94e017a6d15799f))
* **chat:** keep the chat still while rows above the viewport render ([#133](https://github.com/myronsi/messenger-front/issues/133)) ([fd8e049](https://github.com/myronsi/messenger-front/commit/fd8e0491e854b67cf82d890620b02c270e63e519))

## [0.6.5](https://github.com/myronsi/messenger-front/compare/v0.6.4...v0.6.5) (2026-11-02)


### Features

* **chat:** polish chat, menus, media viewer and profiles ([#127](https://github.com/myronsi/messenger-front/issues/127)) ([820d891](https://github.com/myronsi/messenger-front/commit/820d89120dcf5c234ab11c8c2b3d825cb1a05e37))

## [0.6.4](https://github.com/myronsi/messenger-front/compare/v0.6.3...v0.6.4) (2026-11-02)


### Features

* **notifications:** add message alerts and push settings ([#126](https://github.com/myronsi/messenger-front/issues/126)) ([efbd946](https://github.com/myronsi/messenger-front/commit/efbd9468bcad153cd8ba581f4ce310b8ac63b250))


### Performance Improvements

* **ci:** share frontend dependency setup across checks ([#124](https://github.com/myronsi/messenger-front/issues/124)) ([74f405f](https://github.com/myronsi/messenger-front/commit/74f405fe34149d024b679a81e4633b46f92c1e57))

## [0.6.3](https://github.com/myronsi/messenger-front/compare/v0.6.2...v0.6.3) (2026-11-01)


### Features

* connect frontend to Go v2 API for staging migration ([#122](https://github.com/myronsi/messenger-front/issues/122)) ([f97a0b7](https://github.com/myronsi/messenger-front/commit/f97a0b7064513c20994998fab64c7286caf8e894))

## [0.6.2](https://github.com/myronsi/messenger-front/compare/v0.6.1...v0.6.2) (2026-10-09)


### Bug Fixes

* **chat:** keep sockets across token refreshes and catch up after reconnects ([#110](https://github.com/myronsi/messenger-front/issues/110)) ([4d25ac0](https://github.com/myronsi/messenger-front/commit/4d25ac06559f3ef11e81564652b756ff3797a5b8))

## [0.6.1](https://github.com/myronsi/messenger-front/compare/v0.6.0...v0.6.1) (2026-10-09)


### Features

* **docs:** add public help page with what's new and upcoming features ([#108](https://github.com/myronsi/messenger-front/issues/108)) ([30c03a4](https://github.com/myronsi/messenger-front/commit/30c03a47b10644c5944797098ec5ccefc2880b84))

## [0.6.0](https://github.com/myronsi/messenger-front/compare/v0.5.0...v0.6.0) (2026-10-04)


### Features

* **api:** use the contract package and detect outdated clients ([#101](https://github.com/myronsi/messenger-front/issues/101)) ([86682c0](https://github.com/myronsi/messenger-front/commit/86682c0106a4d675fda79b0aa7cd92d491cb44ac))


### Bug Fixes

* **api:** pin the released contract 2.0.0-alpha.1 and backend v0.5.2 ([#107](https://github.com/myronsi/messenger-front/issues/107)) ([86f596f](https://github.com/myronsi/messenger-front/commit/86f596f662d9be341c45bfe988fed6f1c520380a))


### Miscellaneous Chores

* start the 0.6 release train ([#103](https://github.com/myronsi/messenger-front/issues/103)) ([7173179](https://github.com/myronsi/messenger-front/commit/717317998a5efb446ed2da9b36f97bb813653cab))

## [0.5.0](https://github.com/myronsi/messenger-front/compare/v0.4.7...v0.5.0) (2026-10-03)


### Bug Fixes

* accessibility - native context menu, reduced motion, aria-labels ([#90](https://github.com/myronsi/messenger-front/issues/90)) ([7f4c775](https://github.com/myronsi/messenger-front/commit/7f4c775c881b85ccbca2a7c95c605df9f2265ac0))
* remove console logging of message payloads ([#89](https://github.com/myronsi/messenger-front/issues/89)) ([4ab2da5](https://github.com/myronsi/messenger-front/commit/4ab2da56095eaf13802cb030486f2e152d987f34))
* restore original favicon and app icons ([#98](https://github.com/myronsi/messenger-front/issues/98)) ([5091c97](https://github.com/myronsi/messenger-front/commit/5091c976269a135e5ae47faa0b5b31e4b81127d5))


### Miscellaneous Chores

* release 0.5.0 ([#99](https://github.com/myronsi/messenger-front/issues/99)) ([5986626](https://github.com/myronsi/messenger-front/commit/5986626face84e2952216d7a778de229fc3919f0))

## [0.4.7](https://github.com/myronsi/messenger-front/compare/v0.4.6...v0.4.7) (2026-10-03)


### Features

* add PWA support and Capacitor mobile wrapper ([#86](https://github.com/myronsi/messenger-front/issues/86)) ([a6878e3](https://github.com/myronsi/messenger-front/commit/a6878e30701bd89f24294c2ee35ec259693802cd))

## [0.4.6](https://github.com/myronsi/messenger-front/compare/v0.4.5...v0.4.6) (2026-10-03)


### Features

* **chat:** use stored image dimensions and thumbnails ([bf68171](https://github.com/myronsi/messenger-front/commit/bf68171d657d05771c44216f52243db3c5c251ae))


### Bug Fixes

* **auth:** clear recovery share and cached data when the session ends ([7fe0bd6](https://github.com/myronsi/messenger-front/commit/7fe0bd6adfa539180e006c0ef17f229b0ee4556c))
* **auth:** clear recovery share and cached data when the session ends ([bdfa945](https://github.com/myronsi/messenger-front/commit/bdfa945a966485ac2b24db820ffde9ef5b576363))
* **chat-list:** stop unread counts drifting from the server ([f05d5b9](https://github.com/myronsi/messenger-front/commit/f05d5b9c8dc850984635c62c8d6f6d0e36dfc9f8))
* **chat-list:** stop unread counts drifting from the server ([3649205](https://github.com/myronsi/messenger-front/commit/3649205b1ca33e788b01c3d258eb5ff09e699e28))
* **chat:** make the scroll-to-bottom button reliable and accessible ([7e8a1cb](https://github.com/myronsi/messenger-front/commit/7e8a1cb5f85cb5296ee7a7c42a358c2191a7f979))


### Performance Improvements

* **audio:** keep playback progress inside the player and stop eager audio loading ([09c1882](https://github.com/myronsi/messenger-front/commit/09c1882142a335aa9af9c061655814c87b3b9677))
* **chat:** lazy-load message images and reserve their space ([57ef2f6](https://github.com/myronsi/messenger-front/commit/57ef2f6188969a5e03ca8a2639e3db226fa1b732))
* **chat:** memoize message items so an update re-renders only what changed ([eff47c5](https://github.com/myronsi/messenger-front/commit/eff47c51178fcc512538861870423b14d80c3b72))
* **chat:** memoize message items so an update re-renders only what changed ([8b19384](https://github.com/myronsi/messenger-front/commit/8b19384c68c4d669d8096bd33c45542a6026438e))
* **chat:** skip off-screen message rendering and cap loaded history ([7783b1e](https://github.com/myronsi/messenger-front/commit/7783b1e2846580ba97de40833a84429f9fafccec)), closes [#27](https://github.com/myronsi/messenger-front/issues/27)
* **chat:** throttle scroll work and pin to the bottom with ResizeObserver ([4527568](https://github.com/myronsi/messenger-front/commit/45275687d944d88a6added12aab01239207b6871))

## [0.4.5](https://github.com/myronsi/messenger-front/compare/v0.4.4...v0.4.5) (2026-10-03)


### Bug Fixes

* **security:** open WebSockets with a one-time ticket instead of the access token ([304785d](https://github.com/myronsi/messenger-front/commit/304785d0f6491c73c25fce1929fefed0cb472428))
* **security:** open WebSockets with a one-time ticket instead of the access token ([eaa9d6e](https://github.com/myronsi/messenger-front/commit/eaa9d6edcd101badd5c7b16bb90d56d183b5d84d))

## [0.4.4](https://github.com/myronsi/messenger-front/compare/v0.4.3...v0.4.4) (2026-10-02)


### Bug Fixes

* **auth:** disable auto-capitalisation of usernames on mobile ([c4e0733](https://github.com/myronsi/messenger-front/commit/c4e07338d3bfaf81fa07a7abd2330816c003afe2))
* **auth:** disable auto-capitalisation of usernames on mobile ([43f98cc](https://github.com/myronsi/messenger-front/commit/43f98ccc276f8c4d1b79b665d816f6bacda3ec20))
* **auth:** recover password with one user-held part ([6d4f011](https://github.com/myronsi/messenger-front/commit/6d4f0113ab3d21efc388db091b27642619d7fded))
* **auth:** recover password with one user-held part ([0a5574a](https://github.com/myronsi/messenger-front/commit/0a5574a086841baf19a69de62968191b6a5d7dec))
* **auth:** validate and lowercase usernames on registration ([1315b4d](https://github.com/myronsi/messenger-front/commit/1315b4d3dd9b76889d42aa20dfe466c8c53e8fa7))
* **auth:** validate and lowercase usernames on registration ([c33b3c1](https://github.com/myronsi/messenger-front/commit/c33b3c1e9df88d333c302e8ccb9b57a233294209))
* **group-chat:** mark group messages as read when they are viewed ([ac4a64e](https://github.com/myronsi/messenger-front/commit/ac4a64e1d2973c16e1c35ff3922121a761f00f0d))
* **group-chat:** mark group messages as read when they are viewed ([78390fb](https://github.com/myronsi/messenger-front/commit/78390fbb4625c01bb0e606d03a8414a65014d829))

## [0.4.3](https://github.com/myronsi/messenger-front/compare/v0.4.2...v0.4.3) (2026-10-02)


### Bug Fixes

* **chat:** make context menu delete button reliable ([4dada3e](https://github.com/myronsi/messenger-front/commit/4dada3ecb5064b4d87182e3da06c7116ba833509))
* **chat:** make the message context menu delete button reliable ([bc9c91a](https://github.com/myronsi/messenger-front/commit/bc9c91aa124e905bca89091be27adf355f3e0939))
* **chat:** share one message core between chat-room and group-chat ([adbcd34](https://github.com/myronsi/messenger-front/commit/adbcd34ba781a3aea2d20d600847a8105744a3cd))
* **chat:** share one message core between chat-room and group-chat ([851bc21](https://github.com/myronsi/messenger-front/commit/851bc2125fcdf3e7c15f41d56e45ba69da04c1f2)), closes [#26](https://github.com/myronsi/messenger-front/issues/26)

## [0.4.2](https://github.com/myronsi/messenger-front/compare/v0.4.1...v0.4.2) (2026-10-02)


### Bug Fixes

* resolve default and uploaded avatar URLs through one mediaUrl helper ([98696cb](https://github.com/myronsi/messenger-front/commit/98696cb304d7a1e458929ee37151fa9fdefab22a))
* resolve default and uploaded avatar URLs through one mediaUrl helper ([38d75f4](https://github.com/myronsi/messenger-front/commit/38d75f4b487b485a935a2ee320abbfc192d5b740)), closes [#35](https://github.com/myronsi/messenger-front/issues/35)
* show the user profile instead of a blank screen ([38f9028](https://github.com/myronsi/messenger-front/commit/38f9028a02c35b3e026da148af300e3a20844733))
* show the user profile instead of a blank screen ([a80a477](https://github.com/myronsi/messenger-front/commit/a80a47799b9a985477e6481704df9d13bb9f7e10))

## [0.4.1](https://github.com/myronsi/messenger-front/compare/v0.4.0...v0.4.1) (2026-10-02)


### Features

* **MSGC-22:** version the frontend and show versions in the app ([023d784](https://github.com/myronsi/messenger-front/commit/023d78441669e3b1a71c86cbae28b72415675535))
* **MSGC-22:** version the frontend and show versions in the app ([326db09](https://github.com/myronsi/messenger-front/commit/326db09a1a962e14abd511b49d33fe42008aa696))


### Bug Fixes

* **MSGC-40:** send credentials when fetching protected media ([f264572](https://github.com/myronsi/messenger-front/commit/f26457291ad747af72e9273064549221983e1f20))
* **MSGC-40:** send credentials when fetching protected media ([a086e52](https://github.com/myronsi/messenger-front/commit/a086e523f3a8ddfa97197ca3a150df3d1a935f37))
