import { expect, test } from 'claude-code/testing'

import { parseGrepCounts, parseNumstat, parseSingleNumstat, parseStatus, totals } from '../hooks/git'

const STATUS = [
  '# branch.oid 40f650b0000000000000000000000000000000000',
  '# branch.head feature/ABC-12_thing',
  '# branch.upstream origin/feature/ABC-12_thing',
  '# branch.ab +2 -1',
  '1 .M N... 100644 100644 100644 aaa bbb hooks/register.tsx',
  '1 A. N... 000000 100644 100644 000 ccc types/index.d.ts',
  '1 .D N... 100644 100644 000000 ddd ddd old/thing.sh',
  '2 R. N... 100644 100644 100644 eee eee R100 new name.md',
  'old name.md',
  'u UU N... 100644 100644 100644 100644 f1 f2 f3 conflict.ts',
  '? notes.md',
  '',
].join('\0')

test('parseStatus reads the branch headers', () => {
  const { branch } = parseStatus(STATUS)

  expect(branch).toEqual({
    name: 'feature/ABC-12_thing',
    upstream: 'origin/feature/ABC-12_thing',
    ahead: 2,
    behind: 1,
  })
})

test('parseStatus reads each kind of entry, paths with spaces included', () => {
  const { files } = parseStatus(STATUS)

  expect(files).toEqual([
    { path: 'hooks/register.tsx', status: 'modified' },
    { path: 'types/index.d.ts', status: 'added' },
    { path: 'old/thing.sh', status: 'deleted' },
    { path: 'new name.md', status: 'renamed' },
    { path: 'conflict.ts', status: 'conflicted' },
    { path: 'notes.md', status: 'untracked' },
  ])
})

test('parseNumstat reads plain, binary and renamed entries', () => {
  const stdout = ['42\t7\thooks/register.tsx', '-\t-\tlogo.png', '3\t1\t', 'old name.md', 'new name.md', ''].join('\0')
  const counts = parseNumstat(stdout)

  expect(counts.get('hooks/register.tsx')).toEqual({ added: 42, removed: 7 })
  expect(counts.get('logo.png')).toBe('binary')
  expect(counts.get('new name.md')).toEqual({ added: 3, removed: 1 })
  expect(counts.size).toBe(3)
})

test('parseSingleNumstat ignores the path git prints for /dev/null', () => {
  expect(parseSingleNumstat('12\t0\t/dev/null => notes.md\n')).toEqual({ added: 12, removed: 0 })
})

test('totals skips binary and uncounted files', () => {
  expect(
    totals([
      { path: 'a', status: 'modified', lines: { added: 5, removed: 2 } },
      { path: 'b', status: 'added', lines: 'binary' },
      { path: 'c', status: 'untracked' },
      { path: 'd', status: 'deleted', lines: { added: 0, removed: 30 } },
    ]),
  ).toEqual({ added: 5, removed: 32 })
})

test('parseGrepCounts reads each file as lines added, paths with spaces included', () => {
  const counts = parseGrepCounts('new file.txt\x004\nsub/c.ts\x003\n')

  expect(counts.get('new file.txt')).toEqual({ added: 4, removed: 0 })
  expect(counts.get('sub/c.ts')).toEqual({ added: 3, removed: 0 })
  expect(counts.size).toBe(2)
})
