import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(dirname, '../..')
const depcruiseBin = path.resolve(
  rootDir,
  'node_modules/dependency-cruiser/bin/dependency-cruise.mjs',
)

interface DepcruiseJsonOutput {
  summary: {
    error: number
    violations: Array<{ rule: { name: string } }>
  }
}

function runDepcruise(): DepcruiseJsonOutput {
  try {
    const stdout = execFileSync(
      process.execPath,
      [depcruiseBin, 'src', '--config', '.dependency-cruiser.cjs', '--output-type', 'json'],
      { cwd: rootDir, encoding: 'utf8' },
    )
    return JSON.parse(stdout) as DepcruiseJsonOutput
  } catch (error) {
    const execErr = error as { stdout?: string }
    if (execErr.stdout) {
      return JSON.parse(execErr.stdout) as DepcruiseJsonOutput
    }
    throw error
  }
}

describe('Frontières architecturales dependency-cruiser (R3 / §4.3)', () => {
  it('ne signale aucune violation dans src/', () => {
    const output = runDepcruise()
    expect(output.summary.error).toBe(0)
  }, 25_000)

  it('détecte et bloque une importation interdite dans src/modules/*/domain/', () => {
    const fixtureFile = path.resolve(rootDir, 'src/modules/shared/domain/__depcruise_probe.ts')
    fs.writeFileSync(
      fixtureFile,
      "import { getEnv } from '../../../config/env'\nexport const _probe = () => getEnv()\n",
      'utf8',
    )

    try {
      const output = runDepcruise()
      expect(output.summary.error).toBeGreaterThan(0)
      const violatedRules = output.summary.violations.map((v) => v.rule.name)
      expect(violatedRules).toContain('no-framework-or-adapters-in-module-core')
    } finally {
      fs.rmSync(fixtureFile, { force: true })
    }
  }, 25_000)
})
