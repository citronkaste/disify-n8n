import type { IHttpRequestOptions, IDataObject } from 'n8n-workflow';

export const BASE_URL = 'https://disify.com/api';

export type Resource = 'email' | 'domain' | 'bulk';

export interface CheckOptions {
	features?: string[];
	blockPrivacyRelays?: boolean;
	includeResults?: boolean;
}

/** Splits pasted bulk input on commas and whitespace and drops empty entries. */
export function parseEntries(input: string): string[] {
	return input.split(/[\s,]+/).filter((entry) => entry !== '');
}

/**
 * Builds the request for one input item. Redirects are refused so the API key is
 * never forwarded to another host.
 */
export function buildRequest(
	resource: Resource,
	value: string,
	options: CheckOptions,
): IHttpRequestOptions {
	const common = {
		baseURL: BASE_URL,
		headers: { Accept: 'application/json' } as IDataObject,
		json: true,
		disableFollowRedirect: true,
		timeout: 30000,
	};

	if (resource === 'bulk') {
		const body: IDataObject = { email: parseEntries(value).join(','), bulk: 'true' };
		if (options.includeResults) body.json = 'true';
		if (options.blockPrivacyRelays !== undefined) {
			body.block_privacy_relays = String(options.blockPrivacyRelays);
		}
		return {
			...common,
			method: 'POST',
			url: '/email',
			headers: { ...common.headers, 'Content-Type': 'application/x-www-form-urlencoded' },
			body,
		};
	}

	const qs: IDataObject = {};
	if (options.features?.length) qs.features = options.features.join(',');
	if (options.blockPrivacyRelays !== undefined) {
		qs.block_privacy_relays = String(options.blockPrivacyRelays);
	}
	return {
		...common,
		method: 'GET',
		url: `/${resource}/${encodeURIComponent(value.trim())}`,
		qs,
	};
}
