# Reglas del proyecto

## Git y despliegue — OBLIGATORIO

El 2026-11-30 producción se cayó por código que no estaba en git (cambios hechos en otra PC y
publicados sin commit) y copias atrasadas. Son errores graves y no pueden repetirse.

- Antes de trabajar: `git fetch` y `git status -sb`. Si dice `behind`, `git pull` primero.
- Hay dos PCs en este proyecto: todo cambio se sube con commit + push el mismo día. Nada de código
  "solo en mi PC" ni "solo en el servidor".
- Antes de publicar: `git status -sb` debe decir solo `## main...origin/main`, y `npm run build`
  debe terminar sin errores. Se publica solo lo que está en git.
- Orden: **primero el backend** (ver `CLAUDE.md` del backend) y cuando ya diga `Started`, el frontend.
- Después de publicar, recargar con Ctrl+F5 y revisar las pantallas tocadas.

## Rutas y rendimiento

- **Toda pantalla nueva se registra en `src/routes/lazyPages.ts`**, nunca se importa directo en `src/routes/AppRouter.tsx`.
  - Agrega su importador al mapa `loaders` y exporta `export const XPage = lazyPage("XPage");`, luego úsala en `AppRouter.tsx` importándola desde `./lazyPages`.
  - Motivo: cada pantalla se descarga solo al abrirla (code splitting) y se precarga en segundo plano desde `AppShell`. Un import directo la mete de nuevo en el archivo JS inicial y vuelve a hacer lenta la primera carga (login).
  - Excepción: `LoginPage`, `NotFoundPage` y `ForbiddenPage` se quedan en la carga inicial a propósito.
