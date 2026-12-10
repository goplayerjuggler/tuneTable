export default [
	{
		id: "retro",
		title: "Retro",
		theSessionRecordingId: 8214,
		year: 2024,
		urls: ["https://munnellymusic.bandcamp.com/album/retro"],
		credits: [
			{ id: "munnelly_da", instruments: ["accordion", "piano"] },
			{ id: "conneely_mi", instrument: "bouzouki" }
		],
		lead: 1,

		references: [
			{
				trackNumber: 1,
				url: "https://munnellymusic.bandcamp.com/track/the-girl-that-broke-my-heart-s-an-sa-cheo-reels",
				tunes: [
					{ ttId: 663, n: 2 },
					{
						theSessionId: 177,
						notes:
							"I like Munnelly's setting a lot. Here he starts with the third part and then plays the whole thing twice: CCAABBCCAABBCC.",
						n: "7/3"
						//todo?: transcribe?
					}
				],
				duration: "3:08",
				credits: [
					{ id: "munnelly_da", instruments: ["accordion", "piano"] },
					{ id: "conneely_mi", indexes: [1] } //only plays on the second tune
				]
			},
			{
				url: "https://munnellymusic.bandcamp.com/track/the-wearied-lad-tommy-mccarthys-jigs",
				trackNumber: 2,
				tunes: [14933, 11480],
				duration: "4:06"
			},
			{
				trackNumber: 9,
				tunes: [585, { theSessionId: 3802, name: "Mary Brennan's" }],
				duration: "2:14",
				url: "https://munnellymusic.bandcamp.com/track/the-pride-of-the-flock-mary-brennans-flings"
			}
		]
	},
	{
		id: "OLD SCHOOL",
		title: "OLD SCHOOL",
		theSessionRecordingId: 8512,
		year: 2026,
		urls: ["https://munnellymusic.bandcamp.com/album/old-school"],
		credits: [
			"conneely_mi",
			"munnelly_da",
			{ name: "Caitríona Ní Cheannabháin", instrument: "voc" }
		],
		references: [
			{
				url: "https://munnellymusic.bandcamp.com/track/mick-conneelys-fling-the-piper-barry",
				trackNumber: 2,
				tunes: [
					{ ttId: 673, n: 4 },
					{ ttId: 674, n: 4 }
				],
				credits: ["conneely_mi", "munnelly_da"],
				duration: "2:57"
			}
		]
	}
];
