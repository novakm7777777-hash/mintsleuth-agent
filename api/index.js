// Vercel serverless entry: reuse the zero-dependency HTTP server as handler.
import { server } from '../src/server.js';
export default (req, res) => server.emit('request', req, res);
