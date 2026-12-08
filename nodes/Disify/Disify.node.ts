import {
	NodeApiError,
	NodeConnectionTypes,
	NodeOperationError,
	type IExecuteFunctions,
	type IDataObject,
	type IHttpRequestOptions,
	type INodeExecutionData,
	type INodeProperties,
	type INodeType,
	type INodeTypeDescription,
	type JsonObject,
} from 'n8n-workflow';
import { buildRequest, parseEntries, type CheckOptions, type Resource } from './request';

const FEATURES = [
	{ name: 'DKIM', value: 'dkim' },
	{ name: 'Deliverability', value: 'deliverability' },
	{ name: 'DMARC', value: 'dmarc' },
	{ name: 'Domain Age', value: 'domain_age' },
	{ name: 'Inbox Provider', value: 'inbox_provider' },
	{ name: 'SPF', value: 'spf' },
];

const blockPrivacyRelays: INodeProperties = {
	displayName: 'Block Privacy Relays',
	name: 'blockPrivacyRelays',
	type: 'boolean',
	default: false,
	description:
		'Whether to reject privacy relay addresses. Needs a plan that allows it. Leave it out to use the default of your API key or account.',
};

const properties: INodeProperties[] = [
	{
		displayName: 'Resource',
		name: 'resource',
		type: 'options',
		noDataExpression: true,
		options: [
			{ name: 'Bulk', value: 'bulk' },
			{ name: 'Domain', value: 'domain' },
			{ name: 'Email', value: 'email' },
		],
		default: 'email',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['email'] } },
		options: [
			{
				name: 'Check',
				value: 'check',
				description: 'Check an email address for disposable indicators',
				action: 'Check an email address',
			},
		],
		default: 'check',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['domain'] } },
		options: [
			{
				name: 'Check',
				value: 'check',
				description: 'Check a domain for disposable indicators',
				action: 'Check a domain',
			},
		],
		default: 'check',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['bulk'] } },
		options: [
			{
				name: 'Check',
				value: 'check',
				description: 'Check many email addresses and domains in one request',
				action: 'Check many emails and domains',
			},
		],
		default: 'check',
	},
	{
		displayName: 'Email',
		name: 'email',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'name@example.com',
		displayOptions: { show: { resource: ['email'] } },
		description: 'The email address to check',
	},
	{
		displayName: 'Domain',
		name: 'domain',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'example.com',
		displayOptions: { show: { resource: ['domain'] } },
		description: 'The domain to check',
	},
	{
		displayName: 'Entries',
		name: 'entries',
		type: 'string',
		typeOptions: { rows: 4 },
		required: true,
		default: '',
		placeholder: 'name@example.com, example.org',
		displayOptions: { show: { resource: ['bulk'] } },
		description:
			'Email addresses and domains, separated by commas, spaces or new lines. They can be mixed.',
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: { show: { resource: ['email', 'domain'] } },
		options: [
			blockPrivacyRelays,
			{
				displayName: 'Features',
				name: 'features',
				type: 'multiOptions',
				options: FEATURES,
				default: [],
				description: 'Paid checks to run in addition to the core checks',
			},
		],
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: { show: { resource: ['bulk'] } },
		options: [
			blockPrivacyRelays,
			{
				displayName: 'Include Results',
				name: 'includeResults',
				type: 'boolean',
				default: false,
				description:
					'Whether to ask for the result of every entry. Only a response that finishes at once carries them; a queued job returns its session ID.',
			},
		],
	},
];

export class Disify implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Disify',
		name: 'disify',
		icon: { light: 'file:disify.svg', dark: 'file:disify.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Detect disposable email addresses and domains',
		defaults: {
			name: 'Disify',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'disifyApi',
				required: false,
			},
		],
		properties,
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];
		// The key is optional: core checks work without one.
		const hasCredentials = this.getNode().credentials?.disifyApi !== undefined;

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as Resource;
				const field = resource === 'bulk' ? 'entries' : resource;
				const value = (this.getNodeParameter(field, i) as string).trim();
				if (value === '' || (resource === 'bulk' && parseEntries(value).length === 0)) {
					throw new NodeOperationError(this.getNode(), 'Enter at least one value to check', {
						itemIndex: i,
					});
				}
				const options = this.getNodeParameter('options', i, {}) as CheckOptions;

				const request: IHttpRequestOptions = buildRequest(resource, value, options);
				const response = hasCredentials
					? await this.helpers.httpRequestWithAuthentication.call(this, 'disifyApi', request)
					: await this.helpers.httpRequest(request);

				returnData.push({ json: response as IDataObject, pairedItem: { item: i } });
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: { error: (error as Error).message },
						pairedItem: { item: i },
					});
					continue;
				}
				// Re-wrapping a NodeApiError returns the same instance, so set the index first.
				if (error instanceof NodeApiError || error instanceof NodeOperationError) {
					error.context.itemIndex = i;
				}
				throw error instanceof NodeOperationError
					? error
					: new NodeApiError(this.getNode(), error as JsonObject, { itemIndex: i });
			}
		}

		return [returnData];
	}
}
