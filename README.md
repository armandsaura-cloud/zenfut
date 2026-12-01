# ZENFUT

Aplicación personal de apoyo (companion) para escritorio, con una versión web instalable (PWA). Funciona sin conexión con datos locales y los actualiza a diario.

## Stack

- Electron (escritorio) y Vite + React + TypeScript (interfaz)
- Vitest para las pruebas, ESLint y `tsc` para el análisis estático
- Cloudflare Pages Functions para la sincronización opcional

## Scripts

| Comando | Qué hace |
|---|---|
| `npm run dev` | Arranca Vite y Electron en modo desarrollo |
| `npm test` | Ejecuta las pruebas (Vitest) |
| `npm run lint` | Ejecuta ESLint |
| `npm run build` | Compila la app de escritorio |
| `npm run build:web` | Compila la versión web en `dist-web/` |

## Configuración de marca

Los nombres, identificadores y direcciones no están escritos en el código: se leen de `brand.cjs`, que busca, por este orden:

1. la variable de entorno `BRAND_JSON` (el JSON completo; pensada para secretos de CI),
2. el archivo `brand.local.json` (ignorado por git),
3. el archivo `brand.example.json` (valores neutros y públicos).

Para trabajar en local copia `brand.example.json` a `brand.local.json` y pon tus valores. Con los valores de ejemplo (`isExample: true`) todo compila y pasan las pruebas, pero el instalador y el despliegue se niegan a ejecutarse para que esos valores nunca lleguen a los usuarios.
