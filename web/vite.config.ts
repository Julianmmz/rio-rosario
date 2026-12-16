import { createReadStream, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'

/** En desarrollo sirve ../data (o RIO_DATA_DIR) en /data/, para probar con datos locales. */
function datosLocales(): Plugin {
  const raiz = resolve(process.env.RIO_DATA_DIR ?? resolve(__dirname, '../data'))
  return {
    name: 'datos-locales',
    configureServer(server) {
      server.middlewares.use('/data', (req, res, next) => {
        const archivo = join(raiz, decodeURIComponent((req.url ?? '').split('?')[0]))
        if (!archivo.startsWith(raiz) || !existsSync(archivo)) return next()
        res.setHeader(
          'Content-Type',
          archivo.endsWith('.json') ? 'application/json' : 'text/csv; charset=utf-8',
        )
        createReadStream(archivo).pipe(res)
      })
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [datosLocales()],
  build: {
    rollupOptions: {
      input: {
        rio: resolve(__dirname, 'index.html'),
        ahora: resolve(__dirname, 'ahora.html'),
        buques: resolve(__dirname, 'buques.html'),
      },
    },
  },
})
