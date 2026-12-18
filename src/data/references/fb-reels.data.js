export default [
	{
		//title: "Binneas",

		year: 2023,
		type: "video",
		duration: "11:32",
		url: "https://www.facebook.com/MOLSCEALTG4/videos/binneas/913897006491061/",
		notes: `I'm not entirely sure about the instruments I put as mandolin & bouzouki. Happy to be corrected!
This is a lovely medley from some inspiring young musicians. Good arrangements; musicality and good vibes.
Info on FB for this reel: “🎶 Binneas 🎶
🎻 Buaiteoirí Siansa 2023
@GaelLinn”
I'd be interested in more info about the musicians, and the tunes I didn't recognise.`,
		tunes: [
			{
				theSessionId: 4930, //paddy fahey's aka fish street
				n: 2
			},
			{ rhythm: "waltz", startTime: "1:32" },
			{ rhythm: "single jig", tags: "song", startTime: "4:30" },
			{ name: "Pride Of Petravore", rhythm: "hornpipe", theSessionId: 82 },
			{ rhythm: "reel" },
			{
				theSessionId: 1552, //lucy campbell
				startTime: "10:16",
				notes: "in G",
				k: "G",
				n: 2
			}
		],
		credits: [
			{ id: "u", instrument: "mandolin?" },
			{ id: "u", instrument: "flute" },
			{ id: "u", instruments: ["accordion", "voc"] },
			{ id: "u", instruments: ["concertina", "bodhrán"] },
			{ id: "u", instruments: ["fiddle", "voc"] },
			{ id: "u", instruments: ["fiddle", "voc"] },
			{ id: "u", instrument: "bouzouki?" },
			{ id: "u", instrument: "keyboards" }
		]
	},
	{
		type: "video",
		duration: "3:26",
		year: 1999,
		url: "https://www.facebook.com/share/r/1CofhHzjY9/",
		notes: `The same artists recorded this same set on their album [Ragairne](https://thesession.org/recordings/1124).
An extremely well played set of slides. Great energy.`,
		/*
		slides: The Worn Torn Petticoat
		  Mary Willie’s 
The Star Above The Garter  */
		credits: ["begley_se", "murray_ji"],
		tunes: [
			{ theSessionId: 1686, n: 3 },
			{ theSessionId: 365, k: "D", startTime: "1:06", n: 3 },
			{
				theSessionId: 1398,
				startTime: "2:06",
				n: 3,
				notes:
					"Interesting setting here where the first note of the bar comes a bit earlier than usual - somewhere to the end the fourth beatof the preceding bar."
			}
		]
	}
];
