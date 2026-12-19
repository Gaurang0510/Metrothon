import type { IncomingMessage, ServerResponse } from 'node:http';
import { getExpressApp } from '../server/src/index.ts';

export async function GET(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const app = await getExpressApp();
  app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}

export async function POST(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const app = await getExpressApp();
  app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}

export async function PATCH(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const app = await getExpressApp();
  app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}

export async function PUT(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const app = await getExpressApp();
  app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}

export async function DELETE(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const app = await getExpressApp();
  app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}

export async function OPTIONS(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const app = await getExpressApp();
  app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}
