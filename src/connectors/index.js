// Registry of every outside job source the site can import from.
// To add a new provider: create a file like usajobs.js with fetchJobs() + normalize(), then add it here
// and to the provider check in db/migrations.
import { usajobs } from './usajobs.js';
import { greenhouse } from './greenhouse.js';
import { lever } from './lever.js';
import { customJson } from './customJson.js';
import { themuse } from './themuse.js';

export const CONNECTORS = { usajobs, themuse, greenhouse, lever, custom_json: customJson };

export function getConnector(provider) {
  const c = CONNECTORS[provider];
  if (!c) throw new Error(`Unknown provider "${provider}"`);
  return c;
}

/** Public description of providers for the "Add connection" form */
export function describeConnectors({ employer = false } = {}) {
  return Object.values(CONNECTORS)
    .filter((c) => !employer || (c.provider !== 'usajobs' && !c.adminOnly)) // site-wide sources are admin-only
    .map((c) => ({
      provider: c.provider, label: c.label, description: c.description, docsUrl: c.docsUrl,
      secretFields: c.secretFields, configFields: c.configFields, mappingKeys: c.mappingKeys || null,
    }));
}
