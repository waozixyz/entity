import {signal} from "ziran/ui";
import {readData,writeData} from "ziran";
import {languageCodes,languageNames,t} from "./locale";
import {startStandaloneAccounts} from "./account/standalone";
import {ProfileScreen} from "./screens/profile";
startStandaloneAccounts();
const locale=signal<number>(readData("entity","language",0));
function setLocale(value:string) {
  for (let index=0;index<languageCodes.length;index++) if (String(index)===value) {
    locale.value=index;writeData("entity","language",index);return;
  }
}
export function App() {
  return <main className="mui">
    <label htmlFor="entity-language">{t(locale.value,"language")}</label>
    <select id="entity-language" value={String(locale.value)} onChange={setLocale}>
      {languageNames.map((name,index)=><option key={languageCodes[index]} value={String(index)}>{name}</option>)}
    </select>
    <ProfileScreen active={()=>true} locale={()=>locale.value} unlocked={()=>false}/>
  </main>;
}
export default <window title="Entity" w={700} h={800} bg="#ffffff"><App/></window>;
