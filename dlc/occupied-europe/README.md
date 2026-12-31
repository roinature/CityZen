# Poland, 1930s

A culture and story DLC for CityZen. Build a Polish town from 1930; in 1939 the war reaches it. The resistance story follows people who fought back.

## The culture

`pack.json` holds the era: buildings, vehicles, shops, Chronicle facts and story events for 1930, 1939, 1941 and 1943. `models.mjs` builds the houses and public buildings. The firehouse, fire engine and van come from the Art Deco pack, the saloon car from the World War II pack, and the wagon from the Wild West pack. Anything else, such as power stations, uses the game's own models.

    node dlc/occupied-europe/models.mjs           # the buildings

## Stories

Both scenarios play through the game's normal Chronicle & Missions panel, like every other DLC:

- **Poland: market day to occupation** (1930–1943): build homes and shops, open a school and a synagogue, and shelter neighbours during the occupation. When it is finished, it leads to The Rudniki line.
- **The Rudniki line** (autumn 1943): with Mira and Dovid, gather supplies at the partisan camp, cross the forest unseen, lay a charge, let the passenger train go by, stop the supply train, and bring everyone home.

Some missions use the generic `story_choice` objective defined in `shared/src/types/history.ts`: the objective names a story event in `eventId` and is completed when the player makes a choice on that event. Optional `choiceIds` limits which choices count. A `choice_made` story trigger may omit `choiceId` to follow any choice on the earlier event. Any DLC pack can use these fields.

## Packing and tests

From the repository root:

    node --experimental-transform-types --no-warnings dlc/occupied-europe/build.mjs
    npm run dlc:pack-occupied-europe
    node --experimental-transform-types --no-warnings --test client/tests/occupiedEuropeStories.test.ts

## What is history and what is not

- After the Vilna ghetto was destroyed in September 1943, Jewish partisans led by Abba Kovner fought from the Rudniki forest and sabotaged railways. Sources: [USHMM, Abba Kovner](https://encyclopedia.ushmm.org/content/en/article/abba-kovner), [USHMM, Vitka Kempner](https://encyclopedia.ushmm.org/content/en/article/vitka-kempner), [Yad Vashem, the Rudniki forest](https://yadvashem.org/vilna/during/partisans/rudniki-forest.html).
- This mission, Mira and Dovid are invented.
