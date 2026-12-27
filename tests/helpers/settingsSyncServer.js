/** Answers `/api/settings-sync` like the server does. Limits and storage are tested there. */
export default function createSyncServer(userId) {
	const server = {
		/** Who is signed in when a request arrives. */
		userId,
		requests: [],
		revision: 0,
		data: null,
		versions: [],
		refuse: null,
		async fetch(url, { method = "GET", body } = {}) {
			server.requests.push(method);
			const { pathname, searchParams } = new URL(url);
			const refused = server.refuse?.(method, body && JSON.parse(body));
			if (refused) return Response.json(refused.body, refused);
			if (Number(searchParams.get("user")) !== server.userId)
				return Response.json({ error: "Another account" }, { status: 412 });
			const [, version] = pathname.split("/history");
			if (version === "")
				return Response.json({
					versions: server.versions.map(({ revision }) => ({
						revision,
						savedAt: new Date(revision).toISOString(),
					})),
				});
			if (version)
				return Response.json(
					server.versions.find(
						({ revision }) => revision === Number(version.slice(1)),
					),
				);
			if (method === "DELETE") {
				server.revision++;
				server.data = null;
				return new Response(null, { status: 204 });
			}
			if (method === "PATCH") return patch(JSON.parse(body));
			const { revision, data } = server;
			return Response.json(
				Number(searchParams.get("revision")) === revision && revision
					? { revision, unchanged: true }
					: { revision, data },
			);
		},
	};
	return server;

	function patch({ baseRevision, changes }) {
		const { revision, data } = server;
		if (baseRevision !== revision)
			return Response.json(
				{ error: "Conflict", revision, data },
				{ status: 409 },
			);
		if (data) server.versions.unshift({ revision, data });
		server.data = {
			settings: apply(data?.settings, changes.settings),
			keyBindings: apply(data?.keyBindings, changes.keyBindings),
		};
		server.revision++;
		return Response.json({ revision: server.revision });
	}
}

function apply(values, { set, remove }) {
	const result = { ...values, ...set };
	for (const key of remove) delete result[key];
	return result;
}
