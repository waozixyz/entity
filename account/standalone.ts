import {documents} from "../../../modules/storage/documents";
import {generate,publicKey,sign,verify} from "../../../modules/mldsa44/keys";
import {accountStore} from "./store";
import {connectAccounts} from "./state";
export function startStandaloneAccounts() {
  connectAccounts(accountStore(documents("entity"),{generate,publicKey,sign,verify}));
}
