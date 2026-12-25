export default {
	parts: "AABB",
	groups: "alora,su",
	abc: `X:1
T:The Boys Of Ballisodare
R:hop jig
Z:abc-transcription Malcolm Schonfield
Z:abc-copyright CC BY-NC-SA 4.0 (https://creativecommons.org/licenses/by-nc-sa/4.0/)
L:1/8
M:9/8
K:Gmajor
|:"G" D2 G G2 A B2 d|"C" ege d2 e g3|"G" D2 G G2 B d2 B|"D"AGA B2 G "D"E2 G|
 "G" D2 G G2 A B2 d|"C" ege d2 e "D"g2 a|"Em"b2 a g2 e d2 B|"D"AGA B2 G E2 G:|
|: "G" B2 d d2 B d2 B|"D" "_(*)"d3-def "G"g3|"C" B2 d d2 B d2 B|"Am"AGA B2 G E2 "<("">)"D|
 "G"B2 d d2 B d2 B|"Bm" "_(*)"d3-def  g2 a|"C" b2 a g2 e d2 B|"D" AGA B2 G E2 [1 "<("">)"D:| [2 "<("">)"G!D.C.!|]
 "^(*), variation 1 "d3 def g3 || "^(*), variation 2 "dBd e2f g3 |]
 `,
	theSessionId: 1340,
	theSessionSettingId: 14690,
	references: [
		{
			type: "video",
			notes: `Craiceann Bodhrán Festival 2024
I’m very struck by how they play this set. Fast and forward-moving; and there’s something unstoppable about it that reminds me of how French “bourrées à 3 temps” from Auvergne or Limousin are sometimes played. I vaguely remember someone comparing them to how a tractor ploughs a field – it doesn’t stop!`,
			url: "https://youtu.be/cuxgx5lwb8Y",
			credits: [
				{ name: "Joseph Mannion", instrument: "accordion" },
				{ name: "Ellen O’Gorman", instrument: "fiddle" },
				{ name: "Donal Clancy", instrument: "guitar" },
				{ name: "Donnchadh Gough", instrument: "bodhrán" }
			],
			tunes: [
				// N:The Boys of Ballosodare / James Kelly/Cucanandy
				{ theSessionId: 1340, name: "The Boys of Ballosodare", abcX: 1 },
				{ theSessionId: 1492, abcX: 1 },
				{ theSessionId: 1374, abcX: 1 }
			]
		},
		{
			url: "https://www.itma.ie/people/martin-wynne/?track=4",
			credits: ["obeirne_la", "wynne_ma"],
			tunes: [1340, { name: "Tommy Hunt's", rhythm: "hop jig" }]
		}
	]
};
