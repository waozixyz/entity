import { print, randomId } from "ziran";
import { generate, publicKey, sign, verify } from "ziran/mldsa44/keys";
import { createKeys } from "ziran/mesh/keys";
import { collection } from "ziran/mesh/authorization";
import { newBackupPassword, validPasswordText } from "./account/encrypted/passphrase";
import {
  recoveryKeys,
  sealBackup,
  parseBackup,
  openBackup
} from "./account/encrypted/backup";
import { start, poll, cancel } from "ziran/argon2id/derive";
import * as transport from "ziran/http/text";
import { startOnlineBackupStatus } from "./account/encrypted/backup-online";
import type { BackupOperation } from "./account/encrypted/backup-operation";
import {
  failedBackup,
  startSealBackup,
  startOpenBackup
} from "./account/encrypted/backup-operation";

// Argon2id runs in the background: wait by time, generously, so a busy
// machine slows the test down instead of failing it.
function finish(operation: BackupOperation) {
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    const result = operation.poll();
    if (result.state !== "pending") return result;
  }
  operation.cancel();
  throw new Error("backup timeout after 60 s");
}

export function main() {
  if (
    newBackupPassword("short") ||
    !validPasswordText("short") ||
    newBackupPassword("ABCDEFG1") ||
    newBackupPassword("abcdefg😀") ||
    !newBackupPassword("abcde😀f1") ||
    newBackupPassword("abcde😀1")
  ) {
    throw new Error("password policy");
  }
  if (
    collection("account.keys.v1.data") ||
    collection("private.inbe.v1.data") ||
    !collection("private.other.v1.data")
  )
    throw new Error("collection restrictions");
  const operation = failedBackup("password-policy");
  if (operation.poll().state !== "error" || operation.cancel().state !== "error") {
    throw new Error("terminal failure");
  }
  const bytes: number[] = [];
  for (let i = 0; i < 64; i++) bytes.push(i);
  const derived = recoveryKeys(bytes);
  if (
    !derived ||
    derived.proof !==
      "15e98ebd125513272b06a7c72113579f2f3536a709a8e633617480129e408032" ||
    derived.verifier !==
      "4fab5d8e679d36a9bfccce1df2ef9e1bd6ef5cd3f7c47f49f2a84b7e9f34dd6f"
  ) {
    throw new Error("v3 login proof");
  }
  const provider = { generate, publicKey, sign, verify };
  const account = createKeys(provider);
  if (!account.ok) throw new Error("account generation");
  const recovery = { keys: account.keys, context: "test ñ" };
  const salt = "000102030405060708090a0b0c0d0e0f";
  const nonce = "00112233445566778899aabb";
  const text = sealBackup(recovery, derived, salt, nonce);
  if (!text) throw new Error("seal");
  const parsed = parseBackup(text);
  if (
    !parsed ||
    parsed.authenticated !==
      "waozi-account-backup-v3\nalgorithm=ML-DSA-44\nkdf=Argon2id\nmemory_kib=65536\npasses=3\nlanes=1\nsalt=" +
        salt +
        "\nnonce=" +
        nonce
  ) {
    throw new Error("v3 authenticated header");
  }
  const opened = openBackup(parsed, derived, provider);
  if (
    !opened.ok ||
    opened.recovery.context !== recovery.context ||
    opened.recovery.keys.accountId !== account.keys.accountId
  )
    throw new Error("restore");
  derived.seal[0] = 1;
  if (openBackup(parsed, derived, provider).ok) throw new Error("wrong key accepted");
  const kdf = { start, poll, cancel };
  const legacy = finish(startOpenBackup(meshBackup, "mesh fixture 42", kdf, provider));
  if (
    legacy.state !== "opened" ||
    legacy.recovery.keys.accountId !==
      "9f107644c1084526af3bc8098680b05499a2325a644e388fb4f970e058d19d46" ||
    legacy.recovery.context !== "Mesh ñ"
  )
    throw new Error("pre-removal Mesh v3 restore");
  const password = "test password 42";
  const renewed = finish(startSealBackup(legacy.recovery, password, kdf, randomId));
  if (renewed.state !== "sealed") throw new Error("re-save legacy backup");
  const rejected = finish(startOpenBackup(renewed.text, "mesh fixture 42", kdf, provider));
  if (rejected.state !== "error") throw new Error("old backup password accepted");
  const reopened = finish(startOpenBackup(renewed.text, password, kdf, provider));
  if (
    reopened.state !== "opened" ||
    reopened.recovery.keys.accountId !== legacy.recovery.keys.accountId ||
    reopened.recovery.context !== legacy.recovery.context
  )
    throw new Error("legacy identity changed after backup password change");
  const sealed = finish(startSealBackup(recovery, password, kdf, randomId, true));
  if (sealed.state !== "sealed" || !sealed.verifier) throw new Error("seal operation");
  const restored = finish(startOpenBackup(sealed.text, password, kdf, provider));
  if (restored.state !== "opened" || restored.recovery.context !== recovery.context)
    throw new Error("open operation");
  const status = startOnlineBackupStatus(
    {
      origin: "",
      keys: account.keys,
      provider,
      client: () => ({ state: "ready", id: randomId() }),
      now: () => 0,
      current: () => true,
      twoFactor: ""
    },
    transport
  );
  if (
    status.poll().state !== "error" ||
    status.cancel().state !== "error" ||
    status.poll().state !== "error"
  )
    throw new Error("unconfigured node");
  print("PASS Entity backup v3");
}

// Frozen fixture built independently per Mesh edf6f20 (backup.md, backup.c, keys.c).
// ML-DSA-44 seed 00..1f, salt 00..0f, nonce 10..1b. Argon2id derives 64
// bytes. ChaCha20-Poly1305 uses the first 32 and authenticates through nonce.
const meshBackup =
  "waozi-account-backup-v3\nalgorithm=ML-DSA-44\nkdf=Argon2id\n" +
  "memory_kib=65536\npasses=3\nlanes=1\nsalt=000102030405060708090a0b0c0d0e0f\nnonce=101112131415161718191a1b\nciphertext=" +
  "e875ec408f33c94c58149df6f8bb711434f67d07ececb341362f1cc818922fa1cc19ed49dcd8db12b1b1a9d1be8e9728" +
  "edc92f2028ec88003145aa9dfb8fd289fb2f739d89e17de32aad6c82cd194bacb8e201a5b381d4453ea55f2040d167d9" +
  "21aea754cd9241bb4ca5a682977447e7859d3bdbb5038aed6db79163800d2096280699284fdbc75d8f011bd3d77208c5" +
  "e3f733cfd80307904a475957570e1bff6141b2c87e1649014580d7b5366df21e4ee16feb94ae44deec0bdd6a5703ccd8" +
  "fc9c9b7d3b8303eb7d7563f33e270fb99dd8dcd9136fc5282d46f568cbe1bcf8a11980f9b8ab17be1a7e8764277a444c" +
  "bf86d0a677cd2a67326a94be1a892a990018cd0d4a4ac52b67ab555b898b0584a9096746e5b60343141d42261add609a" +
  "e036f02d6a6617b92d6869939d37d02157c1e81ca0b2b2e9586da9754b1c3d1fb76eb79765b56c362b8e7363c900a5f9" +
  "dd43155b6158f8ceb22dc1cbba1843d162c4a26085a48ed65bddcaa3d1643a63302f070095f0cbd98c26952a52a604c7" +
  "50226878e2ccb40dd3077a02c6daf4b6916e26637b805db8d40c74a5317e3b398f242440229597ab5910c73f01ff9b34" +
  "9e2e48141477f7b5a7d0e99e7baf8ad91f998766c6f152aec8ebf7e3b2680abf03a7553b4c82852a0ed7437585e8cab3" +
  "24458a83381b74c70c579809d60da13d1318282b2f1d428b86b48370d1651e24623594a765995e54ade5dbc78721cd31" +
  "f669d22c817c83f54b35c774d6bd4765dc5d20dbada4b2f69d88d91ce9fdb19910d1e66b2e5ccf677ec150f909eb6f87" +
  "e095a6fbb50487b6039a82eb06e62c2c69d29ceb0196bf74404fefac0a6ba54d1b5b535c5c8d172818c69ea98f62076a" +
  "f5a3169521098bdcd3c17388d7683ce3485cbb608a6f2a48dab0b8035a26dc89a8f6a6ac7ace5cd3a456c34e4b76c5b9" +
  "69abdf08a0e616ba801913e1837b238b9c7bf8ac58f109a90a27f518cc69f7a177adc96a86f819da2437acac0da3548e" +
  "8dc22195e48927d71e38148fe57a6204d8498cbaed748e339b9d6bd8389113c87c54f6e838eebdb78a591afda15f3e67" +
  "60563bb078b5d42f4811a1311aafa13cd0e842631c6de66cef4eacc994a95e1d7fb8e685e323b02dbb0f779e9e25e46e" +
  "737a38b4643da2d2a2786fb183e1f6f9456114ed0ba0cee2e88da30999020971060e6e401cab2bce45296e69eec3e676" +
  "c81842e4ace9fe46286600229b4e59982c9ec0ebea69ab2ae02db28060ce1c822b192b753e7a13919845e9e34edcca65" +
  "0eefb56d64abf50221ace50a8e932749257d595006ca14da3a152d5bc22a05169c944108b38bce72420f6992f02d3490" +
  "8deebf32a5b4f3dd8803e47aabe7c17665c61bbcbc04721ce885fb878af3e02a3bba6f8b1271ff770fc87e98c9df405d" +
  "e1cf672b7eedc4b70f01b3a229b92767239a365e4701c89c70f74a99f132aef22f04b0ba7f569ce524ec40c2e42eef3c" +
  "6de28ea8acd79ff26f5ddfd5eba136f85e010abe11c289218de842aaf2bf5958fae2e9167062d5dc15fd95875f2cb118" +
  "7276b03d561fcd2409873557dac0ed84dcb3738574855244802c2fc5e49c40fef259564f9c8c67d376f5027545295d36" +
  "92a61452a71424e7699eee0eab844f91da353a6b1aab8ee7b7011ac9eb0ab495b6b68223b9ccfc50d5a6c23ca15ca261" +
  "511d2af374449455a058d9833bac2a200d91492a4d986278806e2c6e0fe634a813f8167f7e3b7d45bb3b86822c5f01f6" +
  "dd38a590a7be5a772fdd0f9a259e5063a73a77de93269e5d39471306e68b1e80ba453f92fa28903613eb2ea63e0748cd" +
  "be1969dbefcf9c580351bcd2e3b700714b8deffbc40966a51f2ecb1cf22b33dba930309e6928f86f672f6ad5e6ce1a78" +
  "58ffcc78fd43eb402879074a131c81a200cfe1f62ce296f37af5560e29faf074ea10d5daefca7ccc6e26ac0f9d3968a4" +
  "f1d4a32f6ddc19e360470492ad21312c3cbfd541e456d4e90d1bfb0830ee13cb967b1ac2c8e5b51ad12d87d93f2e51ef" +
  "572ba3c2412b964f5d156b1ca2cbaa3fb32b7dc12708a1e1e0c6d78369285ae43bce0dafe6800fab3900784e97c638c0" +
  "b3012bf7d03fa5c2e22e8063060c22906002daf4ecfdbcbfdf5e8e6c9a5a5931f1451abc132eed2580060ce1bec646ed" +
  "4dce8d3d0b86cded7d785812eccb59bbd6668f9ec76ff09f586219fd82e392bed39cdad39597df32fc11c678c4b79202" +
  "d984ffdf5244ab8ac1ccc351b4197694b43c34b60557cd97ed5f791829a298813c78bdae490c612a771b47ebc2ba5703" +
  "668427312c0411b8db7789d4f82ea036bef171f70cdc0147c22ad18263efeb7954ee9aca6c8ae81081f857ac6093b9ef" +
  "8195458d1fbf008a9c84daa2f5fece8f2f098a497aa6c76655496ec69fa211cfeb9c180e9960754ed54edc847765eb15" +
  "8ae5367b923e68e32e6596aede28a6afac752e1d9f042c9929d0a1ebc82cd3c8bd60ae23efce1333746062b2d4a8e171" +
  "0a130e2655c1edda55a66c9dfb7aefbc49df2761e1b784511c3c58170dce80d157de3cf9b19bc32e10c66d87604e951e" +
  "8d4d108dd25b34cdc5fa388397841268f9edbe8bc416a227b499c4a7c33d32f9a92fa55dc782cf7c3e365598cd896d61" +
  "815caccd5468fd6eed660b398f6c369db46535c9356beda3d788933ae963dddfab80363cb9ecf0c7e4733455a806006c" +
  "e5189b8e5effca4805a5324b238405721368b25981278d20f3f4d49a259afa55ae247a88f1a30a275ca31e2ef63cdd11" +
  "51255426e73538791eaaf13eb1064be372d7305c97c338c9d9547ecc187665b55206a2fcf4014ba7bee067842da41347" +
  "26c31212148d27603081279cc1994728fda1f9571fcf0198ef05ad6812303e7b7c0ab22d66d62a97ee1a4b0096bebcae" +
  "cf5b3f187a83b99e114898ee1b289da84e75f1af423aeb70eb2917c99975576ddc86ed01500b5bbaebc5900bf0924f57" +
  "ac7786493fa338f39354b124a45815683bfe486b8af89436fb0b309cb4936740cc7ed312139d2dd5dc4445d0ed44274b" +
  "8849b5dad5e291efce72809800ab5470d69c0e21bc9d190556251a5214c9a836d9521c3eab99c3c12311428102e36ae1" +
  "60dd1395dd7ef064a65c368cf8befc5b41dc7257b7a3effa1ee73bada90570b61e4f906da35de18c1dc521ac80432c24" +
  "9ad54e613aa90eccc9014fe918ab98009d706c67286ec3248b26eb6f234256f00e2c91816eda72d249f2bc2f11166fbb" +
  "86113edfad41cd35f02d4d0a4d359e0d6104dcdb4f3532c167f852209104bcc428d1b03e703bd7daf42d3df94698f8d3" +
  "997294e45afc2d58de52a79a6ec381f403bdd77d8d99b17e2f026b4de74afba0b108da5f5d402831e85bc83191c08562" +
  "21b30509465114d6d8a5e44046d239f528ceef475b57c789be05f051ef084f460507c2a135b0d64935e2e04f6e1c29bf" +
  "8e7ac4e13a725bdc980016f22b5ac59bf954de837e179fbbedffeca790cc34a0a981b90df713243e92de769cf8c9559b" +
  "b19b1d33992335c8909475801359c75631d0e8f325cb2cb3f265c38928bdf3da297371190644226f0733310a214a5b9b" +
  "0fab3dfc16a7d36fc946a7fb2b8a9c7a8a57375964fa610b6a8d84770176dd8608ea74eaec218b4b6e6e26b6ab8a0aa0" +
  "b58a47f618fc0ad66a237233cdeb55b304b6d9620968b1462e2f1248cce30f547f42d2a4ae0aa02a4c25195fbabc1926" +
  "f09b5872a9c296a97746a48bd1c496ca1a2846908365c36366d718fde65d26ccfc144175b1ad26fbf0190f2b3d76e7c6" +
  "aee06549403edd9738b8d217a6bf16ea92c3173672bf7ae2e1cefd16cd80678fb6016920bc2c302b05a4adf71a147ba3" +
  "a3a2db2039492c120bf8be45d813d8fdc4355438325678eaeae5be43e001bc15ad21ffae69a03f3f46d7e5bc31667e23" +
  "ae69231931e4dcd2749e8a8bc2387efba2b5664921c40b13d3868de765366201b55ee79e4bfe0a1aad1bd14dfea7176f" +
  "e79ea7c4d2b6f29bdeb17b3c52b781b55696429936708d8dfd38f9fbb8fd47c27567996178cdd8a53d1e7215aa636f38" +
  "584c759b02dd275f2f22bb9fcba9d94b6fd91e8415205f3d0af22653362e24126fb3c707f96c4e9a30810f854aa95dc4" +
  "f032f2bd96b20202379998a641f22c4da2a3a0bf750df38cd36974b821c6446ba4d9fd540fd99db4caba30e7f2c9043b" +
  "2ae06ff5e473f9526a38968de632d46b9fecaaa56475d261af8bd252d2864ae10698e13c54d915d92190278649bccdf2" +
  "40caf1dfcb899ebb6022ef6f984e6db6e11f029738520e051bb738190c0901ccfbec457febfeaae4a78147ac7d6e257d" +
  "00d5b8ac45e5643cf53e074162a83202ae5192a73eef49fb28cc4e7828d33653e242d0f6989f531bbc0b2df2d82254c9" +
  "3c76d28506e7b9ac7177e2cee3103b96189b909b7a56e43c6ba1f8f907c5f68a1ce46cb9d40f6effd22abae0e234d7e0" +
  "ac5ca95e7460b030b8037895b5faf1e7876813c6efa9f89d5d5f769d40d405d5ddbb0224c6ab9af913b4aaceaaa2dc8e" +
  "4c12debea6cb4e75e28e9a3f6e09cd90ca5fc20bb0a7a4176db0fa5bbe2016d9620d91c5793c2b6de6e033e2ae5d65d4" +
  "7a15a559cf127517fbab51be38a4efddd10c57bff56942758542db2e7c792a4583c9e412d42eac4efce25e08edb075d2" +
  "fe640ea1726c52885bed87051c8f392fec8410d00635b2299a8525c5ae4caab5270ed4e0c8123a93129ddaa433365a37" +
  "65df03658800c775e0937cbc79bcef0549c76fab32f2083085c28b19b5457dd04b140306221efe4ade3a41a4cf18b30b" +
  "aec4f5afec8c1c9d9a94af2ee7179530808d1b7827a316f126ac5454c2fca4752dd8d01f59720383a8948a59cae950e9" +
  "3da1d3c2254446fa20393709b6e15dc5de6b329a92c0b0247c83eaff4570e5ec977167b3863a4186aeb8028918bf5d85" +
  "701c5d4f73e33defd6612b50c0fdb7377cb164cfdbe658a854471e95805a3e0e12d31e32187f347ccf9498fe8123e3fe" +
  "eaf12d1ffc76c4e9d343949d003c3d985208daceaed323f800f56466b046ef0737bd86f5214191e81d58b325c2e0f5ba" +
  "7650cb5a727173cd3e1f05319ce5cd4a4f00df8c5e6f6230db23ad63aa2aee61cb3f479323219f0dabbb6c1b358433ae" +
  "9104fa7ef1af537a1188a5c2db5c0c20674803ee57075896900a108470452ae5e60bd62a4d155fcaa894729534fe7c68" +
  "d259cad0892631f447974d0b6c3fb855623ecfab3d9e5cab232dac4c4ede1ca264acbaf487b28fa6576e7b0be8ad5b97" +
  "5e377c98239549a18c08f2157ea63eec6b68a631a6fed66beec93eba55945dd45cc9793327286face05275fb30c0464c" +
  "a9fb49cde1441767e7f99af7388e0483f20f8bd1a691a64e5f04ad546c950889dbd5c05a29886b7e9d3520f535ee8def" +
  "77f4933bd40e95be694124d514216b08073b4131d4215402577f4c0d0a6cdc234eab85687d997d218b70dff38cc671fa" +
  "13799170d5294c4c6728c86225bd0c734a85ffb7f0657f42b796fa5b41c38bfcb7d041f6f5747e690681dc306ecd9f99" +
  "1bf3a5ae79cea05841fffa727baf3be7a1bb562147bc852d85ab563789a8a4a5cc9d47524408509b732c2f7660fea8bd" +
  "7d2afb095001de9539a1f2d4c718701786ad8692a8ce08733c6d7b2f1bb124df4334299f78e7b2ffc521fb9da4e950fb" +
  "35ae3015e2cf61fab4d22b741cde2ecc49037a9ba8818b2cf31c3b5ca8ef63b30cdc63948f60693547d6a45b56ae618f" +
  "a61b2a1b1d98de86acc45d2731e888f2deb286f9c21de042fe22ed2663585e5cbd9899fe9a64b419abd93d0556b433a4" +
  "00c199ffd02f3ea1ce4be08bb629ae7d1dfd36a4e4776f5908e7ff733dbb79e7def517555b0405f77da2cda239ce1e77" +
  "7c83cf3dbe297f1453f0b10c0e259d37cf6bffa73754fd2232307fb382b77d3838aea5a57cedd07e0da6ef288247308b" +
  "58b92720b88e71b08176f0ab44f9422277140373dbafb1ae7772b5fbc9b7ce4036259eeab7369c45437ce8c10091e703" +
  "bcc0acfd5c717b5ef90076d6e9c8b863b45ce51d8f3e4589e31d3a24eda0024077d8c5e69c96f6ff5406b37d4519edc4" +
  "0edae5fce7c2b763b7ec8faf55dca6645ce38b8251c40b94fca1f215c3d0cba446a4f9d8eba803a10d778b36414b4c54" +
  "1f3cabeebb02527fd3d6a903d6cd1296666e68e96b0dcce6bcdda1d2c38f60abbfcb299a175834697514c88a4a26e321" +
  "f207bbca4ac001ac06debe68ca67555f2a5041539875479857fbaf2cfba16291ed7870faf1475f36f95cf25cc7a346d5" +
  "352df93576cfa2706e1aef14c72a7ecaeb30f515f4de81193f3c377ec3b3a47d63079d73482a1ce62f3ae6e57ea722cf" +
  "f1bfe7462d01f019f8cb6cee2d99ad024f659785fa2575fb86dc080cf394ea1113652800037267bbf948a99d61f91eff" +
  "b27d67923a77923cafe67e56dff4b0033d68a8cfcfdd4f51b0b3def4c50986804ded953cf2fe684df5b8ba2acdefb54c" +
  "566215bddf8e7598818ebccd64f46ed63136e26e78c710eeea1e0e8b145781b1b20348f94d723927c6d4b8d154e9e22e" +
  "67e28c9c3a884a839708f1b4ae96b2db21dab71ad0ba85611d79c865c6e2a741c9a493cfa7902535723614eca15854b2" +
  "c4e63f02e476774425de47474ac6aa74316d925b8c236e8d0013ea6dbb8e184f723857a1d82ce13c4af8b4f6a078c192" +
  "66da06ccc74d9fb9336a64400fccc58794252011f6563073d5b7d99a21d53709a6b8f1611ec777366a5eb0b94764ae82" +
  "872c917f4664e833cd8c7148d89b24a1a22ba27fa508faf3941ce7c4e80e6c9b749142eaf0dc456941dcf471094aa020" +
  "b38dca6946dbba4a6592038c7cbe4b7a5b2b9be358222676202bde4573dc2218a2ec774661976672fa790e88196acf0a" +
  "e455a0b5bc488034513a1705f97cef9717f6d7cdafabc6b0f0b206d81f25f1261f62b0619b948955c12bcbda547e202e" +
  "87d92b3b6d041c4a5c2273e85831d640d73546ab80eafa771169b692a20e2afbd399a26e7b86f64659f7cd82bbbdb3c7" +
  "c35aa0a978380f60d1471679df993a251ba301cce95c9dfe8b7ff9284e2d37e32ce40ad42f716021da8918bacc44e1af" +
  "eba46f2a1aac9b636d36a13dd0c23d74cac1c5963c6009108fd153713b4982d00b81061c3e81023fe58352a089cd9e9d" +
  "0eb37d6a8a5c8a5cf2bebeb8c65c6286d05345018bc07f91d0bb80abc26d10972ca91ec9da2dd3ee4a04696a0e76469f" +
  "6250ec27225f32e1ff3df55375b01b79753a7c69c128206e6f4e483cbce88888a91a26e56066165f6fd2399176fcd0ad" +
  "eaaac182421007d93eaeb46c91e5b641bd85f6c8dc2408c413d89f4dcf06d98e81346ca25261e32b09ef790a1ec6a49b" +
  "52dad9cb3f2aaa745aa4dc88900e325491ed949099b2a7cfdb522c9997a907c3907a4d90ca8f43f3a1ccc7e9a8c337eb" +
  "a4f806bea7f5597b757d9aa8a53c28e13073eb0e909981193ed626b3c1e0f3f832cc443fb7b883bbde5cc4bc668d8607" +
  "4e78baedd954896c5d84b6d5f51e020be36ae9b8cbbb2a063d3d26367bd64236c5ad3b7530dcd4bad8ea42a192c74c13" +
  "f9984c53e38f93fc7684cc02a7cc639b143958cbb228e6eeac771c69bd1d03f121e49a8d0a70a43cad0b5d7388ed16b2" +
  "356a91145ec19453537b0326547db9f0eb37b79327c5745af51bad7bec01b8bff6c9470affb2876ea96e2274eb6f23b9" +
  "cddec4e1cf047dc3b1561ebe1579237991b619fa6546036b2ebac6d334d988c3dd341299a331d764d2f2396e6bcd6966" +
  "b9d9a20326bf9b7337378eb927c73330d1849d52bd8f572767c6462328ff5f1d6d9fcada1e678ab3c6c5c0162b0b2dcc" +
  "525300225595006328fa9e33742e28ed0e05489ec90583ae013bc2f439caea55661f9739393a3166cfd4b5d371b4775b" +
  "211b61943d8d22820a65d56df4f8697bfbd4a3cb580e0715d21d537ef92ae7df8dab99bdd3dffd730aea5cfcdd5ab96f" +
  "ca09763d0e98f6bd7a5612072fb4db0a36a4f38aef300616c2bb3bc9488c42b81da85a27a32c0e5f6c7ebf6328c53e85" +
  "9a73ac9f565a13ae877184503fa4b213d07409b40990215554e8cf0988b5d6cd73b3bb2f140a9209ec7cae47c8a78ee0" +
  "d6b4130295519ea6bae818344de7080ef81c06ecaec40c3854612a034715a1ce2a127457a408974cbb5757792dc9a37b" +
  "be830afadac5285b98438c46dc43c07a21dcd48b099e335768236dda10303407fa27e6174ab0dcb66ccd8016375a9c18" +
  "eb049d3d2e0d49ab79905384e2faa3f880814c85b011d5125ef511f81b6c188340c30a0e539ec67de6593058f36a9793" +
  "7fc9a09c883b1eebd0ad27818fde83ead6028e67e1a5cc7cc137c3e70d67eb6217fb74f44dd0bd4818f56528fefe9fe8" +
  "660b404b4702544c2e6fa808da512842dfe597b94249ccdb2ba40f760cd5353f7e2928cd69580bbeb901b1aa037dfd49" +
  "13da66d11ae19161e076d83804a78101a98699135572df21645f5cb33146e984f308a799b28e8c18290b0be88c8fe166" +
  "a3b196a926d98aa3b8a1e6c1d4e0f8affc7317373376f38b61c2d0dd9ca201413de1064507012b45c1f240a570c02ba9" +
  "df061eebe664f86848edb5626893fb8ed1a46796ab9290beb1b0f6cff515155d088d493b4305fe156ce3243aca54ce3c" +
  "070a2d28bc5c3a6824fd1884eb7b61604a1623c9b3b9ff45fbf5e27c50281467431b508f3b0bcc0805da6250dd140de5" +
  "297b26b7deb70d3f7ee60804f6e6032371eb269a4fcdd21396b8630d2a0e9bf879c733b7528819bff35b59db7e54bd98" +
  "fd68b8ceedbab035892da08e66bc2934c380775e942b9fe70107b117144723e2c27269ca76b16eaae1804b722e2dee9a" +
  "509d80a7599b39185b85bf13dee19ddefaef11d8ca11b37b4a1f5c56f1bac7bf802d13bd2b8d2fe8c200df5407e4ccef" +
  "f72d06717e84e90d130fa96ddd9c98f7c98405e8174668c2b823885e4ccc4cce20da2cd463723ebe583da4bd061f3953" +
  "f04f1c5a69a2e61f2e947fdf183c40d51a2a16d456b03c8a39cc837c91101499867fcd79e24d4bcf654dabc665a69bc5" +
  "e662721b6ac05cb41ac99b85d9cd03da359b3437cf10671a9167cb05cdf42ea5d5d2ff994c01b2036c2278ad090661ac" +
  "533bc42bac7e43ddb96eeea4489a932ec349956f750f72beebcbd4c1d01388cc7bb2c63dcfcbca823f7defb8cf85a151" +
  "6ffe62dd996af3a78bfb1dfdeb8fc6ca64f21ca7f8488d9ff2db885611083c2aa616a180f2d58b54feb0b114116b6da0" +
  "8a76335764e9b6ca701c25ea88aab0502a52f436ff65e3fd4e9c3bae9edd0308fd5fd51fc44e7edea09f3ad031e03e0f" +
  "0e75fadec412c92783b8a501db30b3098793c36ea5c6ab7841c76a716e145c175003f808cea4e3aa441e0851102b93c5" +
  "c60032b110a52a09c84b730e36fde84ebbeed0cd9f6ded8d7062bdec9157c8f8cc18ce6e9443219225ff7f062320971a" +
  "cbaa52ebdf9d692dff6fbcf12e35a7bd439c4702dd36ca91ac3cb0ebb94054c07faa2673370a9d58e3e9ed2682681e01" +
  "08d8a335e948fb10436c42d2477352547512f1d45967dfe64f38c745d968716514979d621a839fa9fa496644e7cfa822" +
  "08ad629056044e415145ad522c6b55989bc42c79b8811a970dc9aec1a0fe4fd71069ca21d795171a74b70a8e11e7f489" +
  "5c7731b974b68eeec52293c4871b0f9ab31d4a26c8ccf0fe16590287c79e7349a4996911b4f31ce8e7ae91427dffad78" +
  "5bb689b29718211632f0863a8942211bba4aa878b031229e545777961b2b43b95fd87fd06f9d4e053a3c4e26f8b262f1" +
  "6a350fcebfce1aae64b056365a2d342d24bb215bbc64bb8263a450e7f46bacfee86c7fd1b4867c4cb615e5938f95af28" +
  "07dcc81ef695ee2d51afb666455d7555d93f1735e828df9e99741a1c95059a4915d26470ca7981f7f8407ab35162e2d9" +
  "111774070dc34451e86abd4256c8b4f1990a0429fe019743660fd98ff2f14dd6f0fa978c775ee9e52067265ca5085e2b" +
  "f99cd51b5661b13e282f760f287ef214a1d90f2b7c762c53498369444a20ff63b85bbe4bfd1ef2ea32a24fdec406ffed" +
  "b388e6ee4f28cff3a55d4f02c0d2c947fc418e8add0ed679027134031a446b456cefd461b91fe4f3ee9b2e0991339b4d" +
  "f49c3cee18e56311a3b677ea0fe8ce80a6d17a57f20d0519e25c5240544a68622e750eb21106f9f1627cd3e0789bfe12" +
  "7f7f09e58c599447565bd8708f63b79138a0eece2c8fd908aa6bca128953acc31dc27556348f920a02a1331b9673a63c" +
  "eaba689962b3660f5bdee262b77854a53a2f0d2782086e9818599b2f3872ddd69a9870e0963b1df9ee87f35c69194a8e" +
  "51f1e43d6002c56cc596cb257c06bebf27b571a9ec989b13a6631b69826d2c843f4568f19e41ddf480c487ed72076744" +
  "edd80f6f92696c8d04fc5297aa62b4a4b750cab9fc573144648250f79ed5d9a1e598f1bb77505b58d48717b3af1fb85a" +
  "461ff0ecaa8486d3ee778a3641f1575c6990d0a822ec97ed1962d26b9c9d4c1f69ea4c0d43c4e1fed4f83237583905e5" +
  "9cbbd4b0122ab50bfb419027fdfa0517d7dbdad42c1c94a968304e34b0e17c344b314488b8623c642f23694aedf8511e" +
  "2fe7ccc73c15f0931db9e03713a5a3f9bc98cc472b00b4caceab8bcc65203ef0214b2d3b420f076e2de2b8fcd2d4e773" +
  "e2642fad4dc00fd820c91b88ffb1a501a913e1ac6893f35879906ab5524cf00281f6b34dfea3279d2c20ce5ffcd3e34b" +
  "e6631bf49a9e4e9fd73c3ab7adec58da433b015341d7cc8f1f35b23688ae45843733e21919164b44ca98d29c3e956cbb" +
  "b2a9f757a6f4d017fea8b5910a7b1d90fa0e7092768ebbc29fe13e250bd577d3d049760a62eb938fb81c759ad92ce6d4" +
  "6dc980bd90c1751e0c9c00a7c18478c3ede6fe4d29bfd38a06a8fdb7aef22c082a5427bb0861762e7b6e0dfdb8a9909d" +
  "2bccaa0d6dd523ba90ad834f02577a13d62b6c89789dcc2d75850d85520ef3e91f9aa5c4f561622dcb0fd5aad9658e3a" +
  "baea860e300bb8a4c5ab8e17422a43d8bccf4a737bdcece489cd7e57d2f0fd81b3a532c461f4be77a754ac2253c0af4a" +
  "d351ce23de7f18a2ebe19b5ab2c16ec32f235c15306c6a40edf3c9587c26ff302ca4ae5666a4d0aaa8083111183478bf" +
  "1dee34";
