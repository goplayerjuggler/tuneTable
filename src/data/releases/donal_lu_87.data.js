export default {
	id: "donal_lu_87",
	url: "https://youtu.be/gVLtA4uX_NM",
	year: 1987,
	title: "Donal Lunny",
	credits: [
		{
			name: "Donal Lunny Band",
			members: [
				{ id: "lunny_do", allInstruments: true },
				{ name: "Nollaig Ní Cathasaigh", instruments: ["fiddle", "viola"] },
				{ id: "ogpotts_se", allInstruments: true },
				{ name: "Steve White", instruments: ["congas", "percussion"] },
				{ name: "Cormac Breathnach", instrument: "flute" },
				{ name: "Arty McGlynn", instrument: "guitar" },
				{ name: "Manus Lunny", instrument: "bouzouki" },
				{ name: "Damien Quinn", instrument: "bodhrán" }
			]
		}
	],
	lead: 1,
	notes: `Beo Beathaioch Sa Cheolaras Naisiunta (Live at the National Concert Hall), Dublin
I listened to this album dozens of times back around 1990; it had a big impact on me. The start of a journey…`,
	references: [
		{
			trackNumber: 1,
			tunes: [
				{ theSessionId: 1353, name: "Across The Hill", rhythm: "jig" },
				{
					theSessionId: 37,
					n: "1 6/7",
					name: "An Fáinne Óir",
					startTime: "2:35",
					notes: `Here, the first time round, the last part is omitted; but it's played the second time round.`
				}
				//the gold ring
			]
			// credits: [{ id: "ogpotts_se", instrument: "uPipes", indexes: [1] }]//if I include this line I have to include all the other credits too! Not worth it...
		},
		{
			trackNumber: 2,
			tunes: [
				{ ttId: 319, name: "Denis Doody’s" },
				{ theSessionId: 1251, name: "The Tolka", rhythm: "polka" }
			]
		},
		{
			trackNumber: 3,
			tunes: [{ theSessionId: 5602, name: "Coast River", rhythm: "slow reel" }]
		},
		{
			trackNumber: 4,
			tunes: [{ theSessionId: 16168, name: "Declan", rhythm: "slow air" }]
		},
		{ trackNumber: 5, tunes: [852] },
		{
			url: "https://youtu.be/HCqF7fU5gro",
			trackNumber: 6,
			tunes: [
				{ theSessionId: 671, name: "Tommy Peoples'" },
				{ theSessionId: 2854, name: "The Maids Of Mullach", rhythm: "reel" },
				{
					theSessionId: 367,
					name: "Major Harrison's Fedora",
					notes: "Played AABB here; the third part is omitted."
				}
			]
		}
	]
};
