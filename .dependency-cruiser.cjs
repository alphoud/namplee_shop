/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-framework-or-adapters-in-module-core',
      comment:
        'R3 (§0, §4.3): Le domaine, les cas d’usage et les ports ne doivent jamais importer Next.js, Payload, Drizzle, un SDK fournisseur, src/adapters, src/app ni src/config/env.',
      severity: 'error',
      from: {
        path: '^src/modules/[^/]+/(domain|application|ports)/',
      },
      to: {
        path: '^(src/adapters/|src/app/|src/config/env)',
      },
    },
    {
      name: 'no-external-framework-packages-in-module-core',
      comment:
        'R3 (§0, §4.3): Interdiction d’importer des frameworks ou SDKs externes dans le cœur des modules.',
      severity: 'error',
      from: {
        path: '^src/modules/[^/]+/(domain|application|ports)/',
      },
      to: {
        path: '^node_modules/(next|payload|@payloadcms|drizzle-orm|pg|@google/genai|better-auth|@aws-sdk|resend|nodemailer)/',
      },
    },
    {
      name: 'no-cross-module-internals',
      comment:
        '§4.2 / §4.3: Un module ne peut consommer un autre module que via son point d’entrée public index.ts (ou src/modules/shared).',
      severity: 'error',
      from: {
        path: '^src/modules/([^/]+)/',
        pathNot: '^src/modules/shared/',
      },
      to: {
        path: '^src/modules/(?!$1/|shared/)([^/]+)/(domain|application|ports)/',
      },
    },
    {
      name: 'no-circular-in-modules',
      comment: 'Aucune dépendance circulaire autorisée dans src/modules.',
      severity: 'error',
      from: {
        path: '^src/modules/',
      },
      to: {
        circular: true,
      },
    },
  ],
  options: {
    doNotFollow: {
      path: 'node_modules',
    },
    tsPreCompilationDeps: true,
    tsConfig: {
      fileName: 'tsconfig.json',
    },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default'],
      mainFields: ['main', 'types', 'typings'],
    },
  },
}
