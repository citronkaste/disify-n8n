import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	Icon,
	INodeProperties,
} from 'n8n-workflow';

import { USER_AGENT } from '../nodes/Disify/request';

export class DisifyApi implements ICredentialType {
	name = 'disifyApi';

	displayName = 'Disify API';

	icon: Icon = { light: 'file:../nodes/Disify/disify.svg', dark: 'file:../nodes/Disify/disify.svg' };

	documentationUrl = 'https://docs.disify.com/guide/authentication.html';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description: 'Sent as the X-Api-Key header. Create one in your Disify account.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				'X-Api-Key': '={{$credentials.apiKey}}',
			},
		},
	};

	// A check counts against the key's quota, like any other request.
	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://disify.com/api',
			url: '/domain/example.com',
			method: 'GET',
			headers: { 'User-Agent': USER_AGENT },
		},
	};
}
