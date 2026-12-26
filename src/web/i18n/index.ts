import i18n from 'i18next'
import {initReactI18next} from 'react-i18next'
import {messages,type Key,type Language} from './language.ts'

// Bundled translations let the user switch languages offline, even during a session.
void i18n.use(initReactI18next).init({
  resources:{en:{translation:messages.en},ru:{translation:messages.ru}},
  lng:'en',fallbackLng:'en',initAsync:false,keySeparator:false,nsSeparator:false,
  interpolation:{escapeValue:false}
})

export function setLanguage(language:Language) {
  document.documentElement.lang=language
  if(i18n.language!==language)void i18n.changeLanguage(language)
}
export const t=(key:Key,values?:Record<string,string|number>)=>values?i18n.t(key,values):i18n.t(key)
export const locale=()=>i18n.language==='ru'?'ru-RU':'en-US'
export const clock=(at:number,seconds=true)=>new Date(at).toLocaleTimeString(locale(),{
  hour:'2-digit',minute:'2-digit',second:seconds?'2-digit':undefined,hourCycle:'h23'
})

// Translate DeskOps messages only. Keep tool and role names as received.
export function message(text:string) {
  if(/^http:\d+$/.test(text))return t('event.http',{code:text.slice(5)})
  return Object.hasOwn(messages.en,text)?t(text as Key):text
}
