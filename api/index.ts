import type { IncomingMessage, ServerResponse } from 'node:http';
import { getExpressApp } from '../server/src/index.ts';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const app = await getExpressApp();
  await new Promise<void>((resolve, reject) => {
    res.on('finish', resolve);
    res.on('close', resolve);
    res.on('error', reject);
    app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
  });
}
