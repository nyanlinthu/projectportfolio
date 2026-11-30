import assert from 'node:assert/strict'
import { splitWeb, webKind, webLinks } from '../src/lib/weblinks'

const doc = 'https://docs.google.com/document/d/1oAW/edit'
assert.deepEqual(webKind(doc), { kind: 'doc', name: 'Google Doc' })
assert.equal(webKind('https://docs.google.com/spreadsheets/d/x').kind, 'sheet')
assert.equal(webKind('https://docs.google.com/presentation/d/x').kind, 'slides')
assert.equal(webKind('https://claude.ai/artifact/Y3iZ').kind, 'claude')
assert.deepEqual(webKind('https://www.example.com/a'), { kind: 'web', name: 'example.com' })

// bare address, trailing punctuation stays text
assert.deepEqual(splitWeb(`Plan: ${doc}.`), [{ text: 'Plan: ' }, { text: doc, url: doc, label: undefined }, { text: '.' }])
// named link
assert.deepEqual(splitWeb(`[Plan v1](${doc}) and more`), [{ text: `[Plan v1](${doc})`, url: doc, label: 'Plan v1' }, { text: ' and more' }])
// only http(s); javascript: and plain words never become links
assert.deepEqual(splitWeb('[x](javascript:alert(1)) www.example.com'), [{ text: '[x](javascript:alert(1)) www.example.com' }])
// no links: one plain part
assert.deepEqual(splitWeb('hello'), [{ text: 'hello' }])
// each address once
assert.equal(webLinks(`${doc} again ${doc}`).length, 1)
console.log('weblinks ok')
