# Exalted Second Edition — Foundry VTT System

Unofficial game system for [Foundry VTT](https://foundryvtt.com/) implementing Exalted 2nd Edition mechanics. Exalted Second Edition has a massive amount of rules, quite a few of them are cool but not used as much as they should because they complicate a session. My goal with the System implementation is to automate as much of the less used rules so they can affect the game without making it a slog. The main example I have on this kind of automation is one possible result of making an attack, which causes the defender to be knocked back when receiving a lot of damage. In such cases you will see the defending token being automatically moved as much as the rules determined that it should. And since the flow of Combat in Exalted allows some defendants to perform a Counterattack as a response you can have a very cinematic moment when your counterattack also generates enough damage that you push the attacker back as well.


 [Current Charm Functionality](https://github.com/Alediran/exalted2e/wiki/Current-Charm-Functionality)




## Module recommendations

While I've been trying to provide as much to the system as possible, like implementing the Combat Wheel directly instead of relying on a module, some things are beyond the scope of the Exalted Second Edition system. Below is my list of recommendations:

- Token Magic FX: not only I recommend it, I included a partial integration (as much as the module I could directly integrate) that allows you to select a different template from Token Magic to use at each level of Anima flare so you can customize your own Anima as much as possible.

- Tokenizer 2: grab whatever image you want for your character and make it dynamic. Between Token Magic and Tokenizer 2 you can build something like the example below, and it took me just a few minutes. The example token is for a Lunar displaying Anima at the Bonfire level which happens when you spend between 11 and 15 Peripheral Essence motes during a scene.

<img width="489" height="323" alt="image" src="https://github.com/user-attachments/assets/afdd604c-2567-4547-938d-4705b1d4c73f" />

- Quench: if you plan to build anything for this system I've already implemented a large suite of tests using this module.

- Dice So Nice: I use it on all the games I run.

## Running tests

The system has a Vitest test suite covering schema derivations and combat math.

    npm install
    npm test
    npm run test:watch     # auto-rerun on save

Tests run in plain Node and do not require a running Foundry instance.

There is also a [Quench](https://github.com/Ethaks/FVTT-Quench) test Integration suite that runs all the current tests requiring Foundry. You need to download the Quench module to run the suite on your own.


The d10 icon used in the intiative panel: https://www.svgrepo.com/svg/320084/d10, the highlight version was recolored using https://onlinesvgeditor.com/

The Caste icons are from https://whitewolf.fandom.com/wiki/Exalted_symbols
