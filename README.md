# Exalted Second Edition — Foundry VTT System

Unofficial game system for [Foundry VTT](https://foundryvtt.com/) implementing Exalted 2nd Edition mechanics. Exalted Second Edition has a massive amount of rules, quite a few of them are cool but not used as much as they should because they complicate a session. My goal with the System implementation is to automate as much of the less used rules so they can affect the game without making it a slog. The main example I have on this kind of automation is one possible result of making an attack, which causes the defender to be knocked back when receiving a lot of damage. In such cases you will see the defending token being automatically moved as much as the rules determined that it should. And since the flow of Combat in Exalted allows some defendants to perform a Counterattack as a response you can have a very cinematic moment when your counterattack also generates enough damage that you push the attacker back as well. I actually saw it happen during a test of an alternative to Chat cards for the Attack flow, it was fun to see that happen.

## Dark Pack Agreement

<img src="assets/darkpack-logo.webp" alt="Dark Pack" width="200" />

This is a fan-made, non-commercial project made under the [Dark Pack Agreement](https://www.paradoxinteractive.com/games/world-of-darkness/community/dark-pack-agreement). It is not official World of Darkness material. It is not made, endorsed or supported by Paradox Interactive AB or White Wolf.

Portions of the materials are the copyrights and trademarks of Paradox Interactive AB, and are used with permission. All rights reserved. For more information please visit [worldofdarkness.com](https://worldofdarkness.com).

## The main window, the Character Sheet.

Players will use the Character type of Actor to build their sheets. You can select your Type in the sheet (which allows you to become an Abyssal after Exalting as a Solar, or turning back into one if your Storyteller gives you redemption). Each type gets their own colour scheme for their Character sheet. Sidereals and Alchemicals get a special per-caste colour scheme.

<table>
 <tr>
  <td><img width="864" height="806" alt="image" src="https://github.com/user-attachments/assets/e2fe8b81-6545-462c-b87d-a4c2f32a8c1b" /></td>
  <td><img width="912" height="729" alt="image" src="https://github.com/user-attachments/assets/e63e70a4-a182-4bcb-af3a-df1a197254d4" /></td>
  <td><img width="912" height="726" alt="image" src="https://github.com/user-attachments/assets/952a97f3-ed05-44f6-873d-ad3e4c2c46df" /></td>
 </tr>
</table>

## Charms

Automation is also a core aspect of Charm implementation. Charms are the main source of Supernatural power in Exalted, so I tried to implement as much functionality for Charms as I could. If you're familiar with Exalted Second Edition you know the incredible flexibility and amount of options you have even to design your own Charms. There are dozens of options to fine tune each Charm, the only limit is GM approval.

<table>
<tr>
 <td><img width="705" height="915" alt="image" src="https://github.com/user-attachments/assets/decfc89a-276a-4275-83a4-448da7754cb2" /></td>
 <td><img width="703" height="917" alt="image" src="https://github.com/user-attachments/assets/146cbbff-68be-4dc9-bdfc-2f5042d75c8c" /></td>
</tr>
</table>

And inspired by the legendary Anathema character creator, which I've used to build dozens of Exalted Second Edition Characters, I also implemented a Charm Tree Visualization. Each tree is dynamically built from all the Charms you currently have available on your game. My own implementation includes all the Charms, Martial Arts and Spells from the books. Given copyright laws I unfortunately can't ship my Compendium with the system, but it's a good way to showcase how it works.

<img width="1283" height="936" alt="image" src="https://github.com/user-attachments/assets/f5b8609b-7b6c-410f-992e-1f9e368aaf7d" />

When opened from a Character Sheet it will feed the Tree view with your information so you can see which Charms you already know, which ones you can learn and which ones are beyond your current reach.

<img width="1439" height="941" alt="image" src="https://github.com/user-attachments/assets/14ced9c6-aa07-456f-bd2a-3ad769c65a74" />


You can view what is currently functional in this document. I update it every time there is new functionality available. [Current Charm Functionality](https://github.com/Alediran/exalted2e/wiki/Current-Charm-Functionality)


## Items (Artifacts, Backgrounds, Familiar, Mundane Equipment, Hearthstones, Manses, and so on)

The Items tab will list all your currently owned Items

<img width="924" height="478" alt="image" src="https://github.com/user-attachments/assets/d0fe667b-d28c-4140-8d21-3197b94e8389" />


### Weapons
Artifact Weapons will indicate with Empty Diamonds how many free Hearthstone sockets your artifact currently has and which Hearthstones you've added. All weapons will display which ammo it currently uses, in the case of Ranged Weapons, and how many attack modes that particular weapon provides. Some weapons can be used in more than one way, knives for example can have both a Melee and Ranged mode of attack.

<table>
 <tr>
  <td><img width="715" height="627" alt="image" src="https://github.com/user-attachments/assets/148be2d2-d88c-4a51-9bf6-0fd148effe99" /></td>
  <td><img width="703" height="637" alt="image" src="https://github.com/user-attachments/assets/4b672fab-9921-412a-8394-15f2ca3702cc" /></td>
 </tr>
</table>

The second tab on an Artifact weapon provides you with the details of that particular Artifact.

<img width="701" height="629" alt="image" src="https://github.com/user-attachments/assets/31957213-bda6-4857-85fa-22e822a27ed7" />

### Shape-shifting

Lunars get a special section in the Inventory that lists all their acquired shapes. Each shape has its own Token. Shape-shifting will switch your character's token images to the one assigned to that shape.

<img width="800" height="438" alt="Shape-shifting Lunar" src="https://github.com/user-attachments/assets/d43651c1-7326-485a-9646-23a1aa4f4bb4" />

## Other implementations.

You can enable your token to display your Caste Icon in the Token Configuration window. Size and positioning are at your command so you can personalize your Caste Icon. It will follow the rules of Peripheral Mote use, between 1 and 3 it will show up as a faintly mark, from 4 motes and above it will be fully displayed as shown in the image below.

<img width="1059" height="940" alt="image" src="https://github.com/user-attachments/assets/14d79669-0fb3-4866-b1f0-22c0113c1969" />


## Module recommendations

While I've been trying to provide as much to the system as possible, like implementing the Combat Wheel directly instead of relying on a module, some things are beyond the scope of the Exalted Second Edition system. Below is my list of recommendations:

- Token Magic FX: not only I recommend it, I included a partial integration (as much as the module I could directly integrate) that allows you to select a different template from Token Magic to use at each level of Anima flare so you can customize your own Anima as much as possible.

- Tokenizer 2: grab whatever image you want for your character and make it dynamic. Between Token Magic and Tokenizer 2 you can build something like the example below, and it took me just a few minutes. The example token is for a Lunar displaying Anima at the Bonfire level which happens when you spend between 11 and 15 Peripheral Essence motes during a scene.

<img width="489" height="323" alt="image" src="https://github.com/user-attachments/assets/afdd604c-2567-4547-938d-4705b1d4c73f" />

- Quench: if you plan to build anything for this system I've already implemented a large suite of tests using this module.

- Dice So Nice: I use it on all the games I run.

## Running tests if you are a developer as well

The system has a Vitest test suite covering schema derivations and combat math.

    npm install
    npm test
    npm run test:watch     # auto-rerun on save

Tests run in plain Node and do not require a running Foundry instance.

There is also a [Quench](https://github.com/Ethaks/FVTT-Quench) test Integration suite that runs all the current tests requiring Foundry. You need to download the Quench module to run the suite on your own.

To have Quench running the test suite you need to follow these steps:

1. Install the Quench module. In Foundry, open Add-on Modules and click Install Module. Search for "Quench" (by Ethaks) and install it.
2. Create the world. In Game Worlds, click Create World. Set these values:
   - Title: anything you like, for example "Exalted 2e Quench".
   - World ID: exalted2e-test. This is required. assertTestWorld() in world.mjs refuses to run in any other world, so the tests cannot touch your real campaign.
   - Game System: Exalted 2e.
   - Core version: v14.
3. Launch the world and log in as Gamemaster.
4. Enable modules. Open Settings, then Manage Modules. Tick Quench and save. Foundry reloads.
5. Create the fixture scene. Create a scene named exactly Quench Fixture. Set these values:
   - Size: 4000 × 3000.
   - Grid: square, 100 px.
   - Padding: 0.25.
   - Background color: #999999.
   - Click Activate Scene, so it is the active scene.
   - Knockback tests need a loaded canvas, and getTestScene() looks up the scene by this name.
6. Run the tests. Open the Quench panel (the flask button in the Scene Controls or the sidebar). Select all batches and click Run.
7. Check the result. The pipeline reports the full suite as 1050 tests. One pending test is normal.

## Acknowledgements

The floating tabs to the right of Character, Charms and Item windows were inspired by the D&D 5e Foundry Implementation. I like how their low intrusiveness on the window doesn't steals space from the body and they are easy to use. 

AI has been used as the equivalent of a Junior Developer to speed up some coding and styling implementations. I've been creating static web pages since 1997, learned how to build dynamic pages back in the age of ASP 3.0 and soon after that moved to .NET in 2007, became a REACT developer in 2019 which. I've done hundreds of CRUD windows for multitudes of systems, integration with third-parties, even building basic CI/CD pipelines by hand for small projects. That's why I used Claude for the most mundane portions of the implementation that I have done so many times before and at this time of my life are just tedious necessities. The core functionality of the system, data structures, interactions between systems and the real meat are still my own, as well as the structure of the UI portions since I tried to emulate the Exalted Second Edition character sheet as much as possible. I did ask Claude to comment on everything because I love heavily commented code. The distributed package is minified in the CI/CD pipeline so you won't have to download those comments on your Production Foundry. This README has also been crafted by my own hands, so I expect to have comments on grammatical mistakes since English is my second language, and while I got a very high note in my IELTS a few years ago I still make mistakes from time to time. 

The d10 icon used in the initiative panel: https://www.svgrepo.com/svg/320084/d10, the highlight version was recoloured using https://onlinesvgeditor.com/

The Caste icons are from https://whitewolf.fandom.com/wiki/Exalted_symbols

The Second Edition logo is from here: https://whitewolf.fandom.com/wiki/Exalted
