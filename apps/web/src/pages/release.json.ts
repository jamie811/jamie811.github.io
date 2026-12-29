import type { APIRoute } from 'astro';
import process from "node:process";

export const GET: APIRoute = () => {
  const commit = process.env.BUILD_COMMIT ?? process.env.GITHUB_SHA ?? 'local';

  if (commit !== 'local' && !/^[0-9a-f]{40}$/.test(commit)) {
    throw new Error('Invalid build commit SHA');
  }

  return new Response(JSON.stringify({ schemaVersion: 1, commit }) + '\n', {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
