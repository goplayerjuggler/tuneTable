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
		id: "munnelly OLD SCHOOL",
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
					{ ttId: 674, n: 4, startTime: "01:42" }
				],
				credits: ["conneely_mi", "munnelly_da"],
				duration: "2:57"
			}
		]
	},
	{
		id: "munnelly ten",
		title: "ten",
		year: 2020,
		credits: [
			{ id: "munnelly_da", instruments: ["melodeon", "piano"] },
			{ id: "fromseier_jo", instruments: ["banjo", "bouzouki"] }
		],
		lead: 2,
		references: [
			{
				trackNumber: 5,
				duration: "3:26",
				tunes: [
					{
						theSessionId: 1335,
						n: 3,
						name: "Bunch of Green Rushes",
						notes: `A striking mixolydian setting. There’s some interesting “surgery” on the C part – it feels like it ends two beats two early; then it’s followed by a version of the A that’s two beats longer, so it all adds up. Makes it sound crooked – great stuff!`
					},
					{
						name: "New Customhouse",
						theSessionId: 175,
						startTime: "1:19",
						n: 2
					},
					{
						theSessionId: 2610,
						name: "Pinch of Snuff",
						n: 3,
						startTime: "2:29"
					}
				],
				url: "https://munnellymusic.bandcamp.com/track/bunch-of-green-rushes-new-customhouse-pinch-of-snuff"
			}
		]
	}
];
