export default [
	{
		id: "orourke_ja_1",
		title: "The Northern Concertina",
		theSessionRecordingId: 5090,
		year: 2015,
		urls: ["https://jasonorourke.bandcamp.com/album/the-northern-concertina"],
		credits: ["orourke_ja"],
		lead: 1,
		references: [
			{
				trackNumber: 2,
				url: "https://jasonorourke.bandcamp.com/track/john-brosnans-the-frozen-mouse-polka-timmy-mccarthys",
				tunes: [3835, 18688, { name: "Timmy McCarthy’s", theSessionId: 7386 }],
				credits: [{ id: "orourke_ja", instrument: "bfConcertina" }, "edey_ti"]
			},
			{
				trackNumber: 7,
				credits: [
					{ id: "orourke_ja", instrument: "cgConcertina" },
					{ id: "clarke_te", instrument: "piano" },
					{ name: "Seonaid Murray", instrument: "saxophone" }
				],
				tunes: [{ ttId: 524 }, { ttId: 523 }],
				url: "https://jasonorourke.bandcamp.com/track/laguilette-arthur",
				duration: "5:46"
			},
			{
				trackNumber: 9,
				credits: [{ id: "orourke_ja", instrument: "bfConcertina" }, "dunne_st"],
				url: "https://jasonorourke.bandcamp.com/track/fahys-fiddle-tell-her-i-am",
				duration: "4:05",
				tunes: [124, 161]
			},
			{
				url: "https://jasonorourke.bandcamp.com/track/aggie-whytes-aggies-wedding",
				trackNumber: 14,
				tunes: [1878, { ttId: 504 }],
				duration: "3:21",
				credits: [
					{ id: "orourke_ja", instrument: "cgConcertina" },
					"clarke_te",
					"dunne_st"
				]
			}
		]
	}
];
