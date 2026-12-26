import en from './en.json' with {type:'json'}
import ru from './ru.json' with {type:'json'}

export const messages={en,ru}
export type Language=keyof typeof messages
export type Choice=Language|'auto'
export type Key=keyof typeof en

export function resolveLanguage(choice:Choice,tag?:string):Language {
  if(choice!=='auto')return choice
  const code=tag?.toLowerCase().split(/[-_]/)[0]
  return code&&Object.hasOwn(messages,code)?code as Language:'en'
}
