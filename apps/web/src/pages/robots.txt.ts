import type { APIRoute } from 'astro';
import { siteConfig } from '../../site.config.mjs';
import { robotsTxt } from '../lib/seo';

export const GET: APIRoute = () => new Response(robotsTxt(new URL(siteConfig.url), siteConfig.noindex));
