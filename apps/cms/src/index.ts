import { createSonicJSApp, mcpPlugin, registerCollections } from '@sonicjs-cms/core';
import type { Bindings, SonicJSConfig } from '@sonicjs-cms/core';

import blogPostsCollection from './collections/blog-posts.collection';
import siteCopyCollection from './collections/site-copy.collection';
import { guardGlobalVariables } from './global-variables-guard';
import { hoistLexicalImportMap } from './lexical-importmap';
import { publishHookPlugin } from './plugins/publish-hook';
import { guardSeedAdmin } from './seed-admin-guard';

// Trigger preview-cms: exercises the new PR-preview dev CMS deploy/migrate/seed path.
registerCollections([blogPostsCollection, siteCopyCollection]);

const config: SonicJSConfig = {
  plugins: {
    // @sonicjs-cms/core@3.0.0-beta.26: DefinedPlugin's `routes[].handler`
    // type (unknown) doesn't structurally satisfy Plugin's (Hono) under this
    // package's own declarations — a pre-existing gap in the beta's types,
    // not a runtime issue (the core example plugin hits the identical
    // error). Confirmed by typechecking sonicjs-blog-base unmodified.
    register: [
      publishHookPlugin,
      // MCP Server. Marking the plugin active in /admin/plugins does nothing on
      // its own — the plugin is opt-in from code, and `register()` is what mounts
      // POST /mcp and the /admin/mcp dashboard. Without this entry the endpoint
      // 404s no matter what the admin UI reports.
      //
      // Auth is delegated: callers present an API key minted at
      // /admin/plugins/api-keys, the core middleware resolves it to a user, and
      // every tool call then runs under that user's document ACL. MCP grants no
      // privilege of its own, so the key's owning user is the whole blast radius.
      mcpPlugin({
        // Posts only. site_copy is a registered collection now, so it *could* be
        // exposed — it is deliberately not. Those strings are the site's chrome,
        // they change a few times a year, and a person editing them in the admin
        // is the whole intended workflow. Nothing an agent does needs to rewrite
        // the masthead.
        expose: ['blog_post'],
        // Writes are on: MCP is the intended path for getting posts in — a human
        // writes the prose, an agent transports it. The body must be the editor's
        // HTML, so build it with markdownToEditorHtml() from
        // @blogstack/blog-client and check it with assertContentShape(); nothing
        // on the server side validates that field, and prose written into it is
        // rendered as raw markup rather than failing.
        //
        // The write set includes publish and delete. Publishing over MCP does not
        // rebuild the site — core dispatches content:after:publish only from its
        // REST content routes, and MCP calls DocumentsService directly — so a post
        // published this way sits in the database until something else triggers a
        // deploy. Publish from the admin instead, which also keeps the decision to
        // go live with a person. Mint the key under a limited user: its owner's
        // document ACL is the entire blast radius — but only because
        // global-variables-guard.ts holds that line. Core authenticates API keys
        // on `/admin/*` too, and the global-variables plugin's admin routes check
        // no permission beyond portal access, so without the guard any key could
        // write a variable that core's content:read hook resolves into posts its
        // user cannot edit.
        types: { blog_post: { read: true, write: true } },
        listLimit: 50,
      }),
    ] as NonNullable<NonNullable<SonicJSConfig['plugins']>['register']>,
  },
};

const app = createSonicJSApp(config);

export default {
  async fetch(request: Request, env: Bindings, ctx: ExecutionContext): Promise<Response> {
    // Nothing here uses the global-variables plugin any more — site copy is the
    // site_copy collection — but the plugin is a core plugin, mounted whether we
    // want it or not, and its write routes carry no authentication. This refuses
    // them. Ahead of the app on purpose: core registers those routes before any
    // user plugin, so a plugin-mounted middleware would never run.
    const refused = guardGlobalVariables(request);
    if (refused) return refused;

    // Core beta.26 mounts an unauthenticated POST /auth/seed-admin that
    // creates or resets fixed-password admin/editor accounts — instant CMS
    // takeover for anyone who can reach the Worker. See seed-admin-guard.ts
    // for why it is a 404, why every method, and why the wrapper (not a
    // plugin) is the only place ahead of core's route table.
    const buried = guardSeedAdmin(request);
    if (buried) return buried;

    // See lexical-importmap.ts — without this the rich text editor never boots
    // in Firefox/Safari and every save fails with "Content is required".
    return hoistLexicalImportMap(request, await app.fetch(request, env, ctx));
  },
};
