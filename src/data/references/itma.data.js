export default [
	{
		urls: [
			"https://www.itma.ie/playlists/padraic-mac-mathunas-monthly-picks-december-2025/?track=7"
		],
		credits: [
			"macmahon_to",
			"hill_no",
			{ name: "John Beag Ó Flatharta", instruments: ["guitar"] }
		],
		tunes: [
			{ theSessionId: 34, name: "Cúnla (The frieze britches)" },
			{ theSessionId: 612, name: "Na ceannabháin bhána (The Fair Cannavans)" },
			{
				theSessionId: 351,
				name: "Cailleach an airgid (The Hag With The Money)"
			}
		]
	},
	{
		type: "video",
		url: "https://www.youtube.com/watch?v=sPXJkUaQH6o",
		duration: "4:20",
		tunes: [
			//James Bryne's slip jig ; Port na síoga [The fairy jig], slip jig ; Drops of Brandy, slip jig

			{ theSessionId: 266, n: 4 },
			{
				theSessionId: 2743,
				startTime: "1:26",
				name: "Port na síoga (The fairy jig)",
				n: 4
			},
			{
				theSessionId: 388,
				startTime: "2:47",
				notes: "Played in G",
				k: "G",
				n: 4
			}
		],
		credits: [{ name: "Dermot McLaughlin", instrument: "fiddle" }],
		year: 2006,
		notes:
			"Recorded at the William Kennedy Piping Festival, Armagh. 294-ITMA-DVCAM"
	},
	{
		//Rakish Paddy; The wheels of the world
		credits: ["morrison_ja", { id: "u", instrument: "piano" }],
		url: "https://www.itma.ie/playlists/sligo-fiddle-masters/?track=17",
		tunes: [{ theSessionId: 86 }, 1010]
	},
	{
		credits: ["harrington_ka", { name: "Moya Acheson (piano)" }],
		duration: "2:56",
		year: 1938,
		url: "https://www.itma.ie/blog/lesser-known-musicians-of-the-78-rpm-era/?track=8",
		//Farrell Gara; The scholar
		tunes: [
			{ theSessionId: 234, name: "Farrell Gara", n: 3 },
			{
				theSessionId: 94,
				n: "2 1/2",
				startTime: "~1:34",
				notes: "AABB AABB AA"
			}
		],
		tags: "78"
	}
];
