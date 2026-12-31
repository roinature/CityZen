# Poland, 1930s

A culture and campaign DLC for CityZen. Build a Polish town from 1930; in 1939 the war reaches it. The campaign follows people who fought back, and you always play the resistance.

## The culture

`pack.json` holds the era: buildings, vehicles, shops, Chronicle facts and story events for 1930, 1939, 1941 and 1943. `models.mjs` builds the houses and public buildings. The firehouse, fire engine and van come from the Art Deco pack, the saloon car from the World War II pack, and the wagon from the Wild West pack. Anything else, such as power stations, uses the game's own models.

    node dlc/occupied-europe/models.mjs           # the buildings

## Mission 1: The Rudniki line

Rudniki forest near Vilna, autumn 1943. Collect explosives at the partisan camp, reach the railway unseen, lay a charge, let the passenger train go by, stop the supply train, and bring Mira and Dovid home.

Press **Campaign: Resistance** at the bottom of the game while the pack is mounted. The town underneath is not drawn meanwhile, but its simulation keeps running: a DLC has no way to pause it.

WASD and mouse, Shift run, C crouch, E use, Q hold or follow, G stone, R reload, right mouse aim, left mouse or F shoot, M sound, Esc pause.

## How it is made

The mission runs on CityZen's own terrain, woods, railway, sky, characters and trains. `src/plugin.ts` is the entry; `src/mission.ts` holds the rules and knows nothing about graphics; `src/scene.ts` draws them. All of it is bundled into `plugin.js`, so **rebuild after editing `src/` or after changes to the game's renderer**.

From the repository root:

    node dlc/occupied-europe/build.mjs            # plugin.js and the rifle model
    node dlc/occupied-europe/build.mjs --cart     # also the .cart.png
    npx tsc -p dlc/occupied-europe                # type-check (also lists the game's own errors, if any)
    node --experimental-transform-types --no-warnings --test dlc/occupied-europe/tests/mission.test.ts

## What is history and what is not

- After the Vilna ghetto was destroyed in September 1943, Jewish partisans led by Abba Kovner fought from the Rudniki forest and sabotaged railways. Sources: [USHMM, Abba Kovner](https://encyclopedia.ushmm.org/content/en/article/abba-kovner), [USHMM, Vitka Kempner](https://encyclopedia.ushmm.org/content/en/article/vitka-kempner), [Yad Vashem, the Rudniki forest](https://yadvashem.org/vilna/during/partisans/rudniki-forest.html).
- This mission, Mira and Dovid are invented.
- The land is a wooded tile of CityZen's Loire Valley map, standing in for Rudniki.
- The engine is CityZen's Class 47, a British diesel from the 1960s, painted dark. The coaches are its too. A steam engine would be right.
- The huts are the cabin from the Wild West pack, and the guards' hut is from the World War II pack.
