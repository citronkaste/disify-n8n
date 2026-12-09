const assert = require('node:assert/strict');
const test = require('node:test');
const { existsSync } = require('node:fs');
const path = require('node:path');
const { NodeApiError, NodeOperationError } = require('n8n-workflow');
const { Disify } = require('../dist/nodes/Disify/Disify.node.js');
const { DisifyApi } = require('../dist/credentials/DisifyApi.credentials.js');

const manifest = require('../package.json');

/** A stand-in for IExecuteFunctions that records every HTTP call. */
function context({ params, keyed = false, respond, continueOnFail = false }) {
	const calls = [];
	const record = (kind) => async (...args) => {
		calls.push({ kind, args });
		return respond ? respond() : { format: true };
	};
	const items = Array.isArray(params) ? params : [params];
	return {
		calls,
		getInputData: () => items.map(() => ({ json: {} })),
		getNode: () => ({
			name: 'Disify',
			type: '@disify/n8n-nodes-disify.disify',
			typeVersion: 1,
			id: 'test',
			position: [0, 0],
			parameters: {},
			credentials: keyed ? { disifyApi: { id: '1', name: 'Disify' } } : undefined,
		}),
		getNodeParameter: (name, i, fallback) => items[i][name] ?? fallback,
		continueOnFail: () => continueOnFail,
		helpers: {
			httpRequest: record('anonymous'),
			httpRequestWithAuthentication: record('authenticated'),
		},
	};
}

const run = (ctx) => new Disify().execute.call(ctx);

test('email check sends GET with an encoded address, features and the key', async () => {
	const ctx = context({
		keyed: true,
		params: {
			resource: 'email',
			email: ' a+b@mailinator.com ',
			options: { features: ['spf', 'dmarc'], blockPrivacyRelays: false },
		},
		respond: () => ({ format: true, disposable: true }),
	});
	const [out] = await run(ctx);

	assert.deepEqual(out[0].json, { format: true, disposable: true });
	assert.deepEqual(out[0].pairedItem, { item: 0 });
	const [{ kind, args }] = ctx.calls;
	assert.equal(kind, 'authenticated');
	assert.equal(args[0], 'disifyApi');
	assert.equal(args[1].method, 'GET');
	assert.equal(args[1].baseURL, 'https://disify.com/api');
	assert.equal(args[1].url, '/email/a%2Bb%40mailinator.com');
	assert.deepEqual(args[1].qs, { features: 'spf,dmarc', block_privacy_relays: 'false' });
	assert.equal(args[1].disableFollowRedirect, true);
});

test('without a credential the request is anonymous and carries no key', async () => {
	const ctx = context({ params: { resource: 'domain', domain: 'tempmail.com' } });
	await run(ctx);

	const [{ kind, args }] = ctx.calls;
	assert.equal(kind, 'anonymous');
	assert.equal(args[0].url, '/domain/tempmail.com');
	assert.deepEqual(args[0].qs, {});
	assert.equal(JSON.stringify(args[0].headers).toLowerCase().includes('x-api-key'), false);
});

test('bulk check posts the entries as a form with bulk=true', async () => {
	const ctx = context({
		keyed: true,
		params: {
			resource: 'bulk',
			entries: 'a@mailinator.com, tempmail.com\nb@gmail.com',
			options: { includeResults: true, blockPrivacyRelays: true },
		},
	});
	await run(ctx);

	const [{ args }] = ctx.calls;
	assert.equal(args[1].method, 'POST');
	assert.equal(args[1].url, '/email');
	assert.equal(args[1].headers['Content-Type'], 'application/x-www-form-urlencoded');
	assert.deepEqual(args[1].body, {
		email: 'a@mailinator.com,tempmail.com,b@gmail.com',
		bulk: 'true',
		json: 'true',
		block_privacy_relays: 'true',
	});
});

test('bulk check without options sends only the entries and the bulk flag', async () => {
	const ctx = context({ params: { resource: 'bulk', entries: 'a@mailinator.com' } });
	await run(ctx);

	assert.deepEqual(ctx.calls[0].args[0].body, { email: 'a@mailinator.com', bulk: 'true' });
});

test('every input item makes its own request and keeps its pairing', async () => {
	const ctx = context({
		params: [
			{ resource: 'email', email: 'a@mailinator.com' },
			{ resource: 'email', email: 'b@gmail.com' },
		],
	});
	const [out] = await run(ctx);

	assert.equal(ctx.calls.length, 2);
	assert.deepEqual(out.map((item) => item.pairedItem), [{ item: 0 }, { item: 1 }]);
});

test('an HTTP error becomes a NodeApiError', async () => {
	const ctx = context({
		params: { resource: 'email', email: 'a@mailinator.com' },
		respond: () => {
			throw Object.assign(new Error('Request failed with status code 401'), {
				httpCode: '401',
				description: 'Invalid API key',
			});
		},
	});

	await assert.rejects(run(ctx), (error) => {
		assert.ok(error instanceof NodeApiError);
		assert.equal(error.httpCode, '401');
		return true;
	});
});

test('a NodeApiError keeps the index of the item that failed', async () => {
	for (const keyed of [true, false]) {
		const ctx = context({
			keyed,
			params: [
				{ resource: 'email', email: 'a@mailinator.com' },
				{ resource: 'email', email: 'b@gmail.com' },
				{ resource: 'email', email: 'c@gmail.com' },
			],
			respond: () => {
				if (ctx.calls.length === 2) {
					throw new NodeApiError(ctx.getNode(), { message: 'Unauthorized', httpCode: '401' });
				}
				return { format: true };
			},
		});

		await assert.rejects(run(ctx), (error) => {
			assert.ok(error instanceof NodeApiError);
			assert.equal(error.context.itemIndex, 1);
			return true;
		});
	}
});

test('continue on fail returns the message for that item and goes on', async () => {
	let n = 0;
	const ctx = context({
		continueOnFail: true,
		params: [
			{ resource: 'email', email: 'a@mailinator.com' },
			{ resource: 'email', email: 'b@gmail.com' },
		],
		respond: () => {
			if (n++ === 0) throw new Error('Too Many Requests');
			return { format: true };
		},
	});
	const [out] = await run(ctx);

	assert.deepEqual(out[0].json, { error: 'Too Many Requests' });
	assert.deepEqual(out[1].json, { format: true });
});

test('empty input is refused before any request', async () => {
	for (const params of [
		{ resource: 'email', email: '  ' },
		{ resource: 'bulk', entries: ' , ,\n' },
	]) {
		const ctx = context({ params });
		await assert.rejects(run(ctx), (error) => error instanceof NodeOperationError);
		assert.equal(ctx.calls.length, 0);
	}
});

test('the credential sends the key as X-Api-Key and is a password field', () => {
	const credential = new DisifyApi();
	assert.equal(credential.name, 'disifyApi');
	assert.equal(credential.authenticate.properties.headers['X-Api-Key'], '={{$credentials.apiKey}}');
	assert.equal(credential.properties[0].typeOptions.password, true);
	assert.equal(credential.test.request.baseURL, 'https://disify.com/api');
});

test('the key is required inside the credential', () => {
	const apiKey = new DisifyApi().properties.find((property) => property.name === 'apiKey');
	assert.equal(apiKey.required, true);
});

test('the credential is optional on the node', () => {
	const [credential] = new Disify().description.credentials;
	assert.deepEqual(credential, { name: 'disifyApi', required: false });
});

test('the package declares what n8n verification needs and nothing at runtime', () => {
	assert.match(manifest.name, /^@disify\/n8n-nodes-/);
	assert.ok(manifest.keywords.includes('n8n-community-node-package'));
	assert.equal(manifest.license, 'MIT');
	assert.equal(manifest.dependencies, undefined);
	assert.deepEqual(manifest.files, ['dist']);
	assert.match(manifest.repository.url, /github\.com\/citronkaste\/disify-n8n/);
	for (const file of [...manifest.n8n.nodes, ...manifest.n8n.credentials]) {
		assert.ok(existsSync(path.join(__dirname, '..', file)), file);
	}
});

test('every request and the credential test send User-Agent disify-n8n/<package version>', async () => {
	const expected = `disify-n8n/${manifest.version}`;
	for (const [resource, keyed, extra] of [
		['email', true, { email: 'a@b.com' }],
		['domain', false, { domain: 'b.com' }],
		['bulk', true, { entries: 'a@b.com' }],
	]) {
		const ctx = context({ keyed, params: { resource, ...extra } });
		await run(ctx);
		assert.equal(ctx.calls[0].args[keyed ? 1 : 0].headers['User-Agent'], expected, resource);
	}
	assert.equal(new DisifyApi().test.request.headers['User-Agent'], expected);
});
