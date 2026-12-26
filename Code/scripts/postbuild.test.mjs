import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

test('postbuild handles spaces in project paths and preserves assets while stripping hidden files and maps', () => {
  const root = mkdtempSync(join(tmpdir(), 'vivex build '))
  try {
    mkdirSync(join(root, 'scripts'))
    mkdirSync(join(root, 'dist', 'assets'), { recursive: true })
    mkdirSync(join(root, 'dist', '.hidden'))
    copyFileSync(new URL('./postbuild.mjs', import.meta.url), join(root, 'scripts', 'postbuild.mjs'))
    writeFileSync(join(root, 'dist', 'assets', 'app.js'), 'app-content')
    writeFileSync(join(root, 'dist', 'assets', 'app.js.map'), 'source-map')
    writeFileSync(join(root, 'dist', '.hidden', 'secret'), 'hidden-content')
    writeFileSync(join(root, 'dist', '.config'), 'hidden-config')
    const result = spawnSync(process.execPath, [join(root, 'scripts', 'postbuild.mjs')], { encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr)
    assert.equal(readFileSync(join(root, 'dist', 'assets', 'app.js'), 'utf8'), 'app-content')
    assert.equal(existsSync(join(root, 'dist', 'assets', 'app.js.map')), false)
    assert.equal(existsSync(join(root, 'dist', '.hidden')), false)
    assert.equal(existsSync(join(root, 'dist', '.config')), false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
