import company from './api/company.js'
import { defineConfig } from 'vite'
import handler from './api/market.js'
import dividend from './api/dividend.js'
function mount(server) {
  for (const [path, serve] of [
    ['/api/market', handler],
    ['/api/dividend', dividend],
    ['/api/company', company],
  ])
    server.middlewares.use(path, async (req, res) => {
      req.query = Object.fromEntries(new URL(req.url, 'http://localhost').searchParams)
      let text = ''
      for await (const chunk of req) {
        text += chunk
        if (text.length > 8000) {
          res.statusCode = 413
          return res.end()
        }
      }
      try {
        req.body = JSON.parse(text)
      } catch {
        req.body = {}
      }
      res.status = (s) => {
        res.statusCode = s
        return res
      }
      res.json = (v) => {
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify(v))
      }
      await serve(req, res)
    })
}
export default defineConfig({
  build: {
    manifest: 'app-build.json',
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom/client'],
          listings: ['./src/listings.json'],
          survey: ['./src/themeSurvey.json'],
          themes: ['./src/themeCatalog.json', './src/themeMentions.json', './src/themeMatcher.js'],
          disclosures: ['./src/issuerSources.json', './src/dividendPolicies.json'],
        },
      },
    },
  },
  plugins: [{ name: 'local-api', configureServer: mount, configurePreviewServer: mount }],
})
