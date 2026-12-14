import { defineConfig } from 'vite'
import handler from './api/market.js'
function mount(server) {
  server.middlewares.use('/api/market', async (req, res) => {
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
    await handler(req, res)
  })
}
export default defineConfig({
  plugins: [{ name: 'local-api', configureServer: mount, configurePreviewServer: mount }],
})
