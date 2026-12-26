import test from 'node:test'
import assert from 'node:assert/strict'
import {messages,resolveLanguage} from '../src/web/i18n/language.ts'
import {preferences} from '../src/web/preferences.ts'
import {demo} from '../src/server/demo.ts'

test('Manual language overrides regional settings, with English as the fallback',()=>{
  assert.equal(resolveLanguage('en','ru-RU'),'en')
  assert.equal(resolveLanguage('ru','en-US'),'ru')
  for(const tag of ['ru','RU','ru-RU','ru_KZ'])assert.equal(resolveLanguage('auto',tag),'ru')
  for(const tag of [undefined,'','en-GB','fr','constructor'])assert.equal(resolveLanguage('auto',tag),'en')
  for(const language of ['auto','en','ru'])assert.equal(preferences({language}).language,language)
  assert.equal(preferences({language:'unknown'}).language,'auto')
})

test('Translations have matching keys and parameters, nonempty values and demo coverage',()=>{
  const {ru,en}=messages
  assert.deepEqual(Object.keys(ru).sort(),Object.keys(en).sort())
  const params=(s:string)=>s.match(/{{\w+}}/g)?.sort()??[]
  for(const key of Object.keys(en) as (keyof typeof en)[]) {
    assert.ok(ru[key].trim()&&en[key].trim(),key)
    assert.doesNotMatch(en[key],/\p{Script=Cyrillic}/u,key)
    assert.deepEqual(params(ru[key]),params(en[key]),key)
  }
  for(const p of demo('day',10000000)(0).people) {
    for(const text of [p.task,p.reason,...p.history.filter(e=>!e.step).map(e=>e.text)])
      if(text)assert.ok(Object.hasOwn(en,text),text)
  }
})
