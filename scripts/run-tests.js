#!/usr/bin/env node
'use strict';
// npm test — runs every test script below, several at a time, and prints only what matters:
// one summary line when all pass, or the full output of EVERY failing script (not just the first).
//
//   npm test                    all tests, in parallel
//   npm test -- sim playtest    only scripts whose name contains one of the words
//   npm test -- --verbose       also print the output of passing scripts
//   npm test -- --serial        one at a time (use when a failure looks load-related)
//   npm test -- --list          print the script names and exit
//   TEST_JOBS=<n>               how many run at once (default: CPU count)
//
// To add a test: append its file name (plus any arguments) to TESTS. Each script must exit
// non-zero on failure, need no DB/network, and be safe to run alongside the others.
// Other scripts read the list with require('./run-tests').TESTS.

const { spawn } = require("child_process");
const os = require("os");
const path = require("path");

const TESTS = [
  "engine-smoke-test.js",
  "sim-part-reflexive-test.js",
  "sim-part-reflexive-test.js scripts/fixtures/parts/who-chooses.json",
  "sim-part-grant_keyword-test.js",
  "sim-part-amount-test.js",
  "sim-part-amount-p35b-test.js",
  "sim-part-amount-p35d-test.js",
  "sim-part-amount-p35e-test.js",
  "sim-part-amount-p35f-test.js",
  "sim-part-keyword-p38c-test.js",
  "sim-part-p20-test.js scripts/fixtures/parts/bounce.json",
  "sim-part-p20-test.js scripts/fixtures/parts/tuck.json",
  "sim-part-p20-test.js scripts/fixtures/parts/tap.json",
  "sim-part-p20-test.js scripts/fixtures/parts/untap.json",
  "sim-part-p23-test.js scripts/fixtures/parts/change_type.json",
  "sim-part-p23-test.js scripts/fixtures/parts/set_pt.json",
  "sim-part-p23-test.js scripts/fixtures/parts/transform_flip.json",
  "sim-part-p23-test.js scripts/fixtures/parts/change_type-p23b.json",
  "sim-part-p23-test.js scripts/fixtures/parts/change_type-p23c.json",
  "sim-part-p23-test.js scripts/fixtures/parts/transform_flip-p23c.json",
  "sim-part-put_counter-test.js",
  "sim-part-create_token-test.js",
  "engine-integration-test.js",
  "phash-smoke-test.js",
  "warp-smoke-test.js",
  "semantics-validator-test.js",
  "semantics-interactions-test.js",
  "semantics-rules-fixtures.js --snapshot",
  "semantics-quality-fixtures.js --snapshot",
  "semantics-deck-test.js",
  "semantics-recommender-test.js",
  "test-adds-scoring.js",
  "test-adds-why-edhrec.js",
  "test-adds-curve-commander.js",
  "test-adds-pool-toggle.js",
  "test-adds-token-exclusion.js",
  "test-adds-require-role-tag.js",
  "test-adds-zero-role-target.js",
  "test-deck-plan.js",
  "test-deck-themes.js",
  "test-burn-roles.js",
  "test-removal-roles.js",
  "test-deck-architecture.js",
  "test-arch-sub-menu.js",
  "test-arch-panel-menu.js",
  "test-commander-plan-ext.js",
  "test-foundation-engine.js",
  "test-foundation-deck-suite.js",
  "test-foundation-lab.js",
  "test-foundation-golden.js",
  "test-foundation.js",
  "test-archetype-role-bridge.js",
  "test-deck-cut-matching.js",
  "test-deck-planning-persist.js",
  "test-collection-wipe-guard.js",
  "test-collection-view-toggle-scope.js",
  "test-deck-planning-merge.js",
  "test-deck-decklist-text.js",
  "test-deck-ops.js",
  "test-deck-compare.js",
  "test-deck-op-clobber.js",
  "test-cors-origins.js",
  "test-oauth-providers.js",
  "test-oauth-link-policy.js",
  "test-gameplan-projected-mainboard.js",
  "test-gameplan-early-ramp.js",
  "test-plan-envelope-p25.js",
  "test-inspector-mainboard-moves.js",
  "test-deck-history-actions.js",
  "test-new-game-deck-picker.js",
  "test-game-seats.js",
  "test-game-num-wheel.js",
  "test-deck-extra-zone-stack-peek.js",
  "test-arch-card-menu.js",
  "test-arch-sort-group.js",
  "test-surge-foil-overlay.js",
  "test-collection-history.js",
  "test-card-image-loading.js",
  "test-collection-ops.js",
  "test-unsynced-save-guard.js",
  "test-price-chart-window.js",
  "test-inspector-deck-nav-order.js",
  "sim-kernel-test.js",
  "sim-playtest-cards-test.js",
  "sim-playtest-cards-2-test.js",
  "sim-playtest-cards-3-test.js",
  "sim-playtest-forms-test.js",
  "sim-playtest-k2-test.js",
  "sim-playtest-k3-test.js",
  "sim-playtest-f1-test.js",
  "sim-playtest-ev1-test.js",
  "sim-playtest-ev2-test.js",
  "sim-playtest-ev2-actions-test.js",
  "sim-playtest-damage-test.js",
  "sim-playtest-km1-test.js",
  "sim-playtest-k7-test.js",
  "sim-playtest-k7b-test.js",
  "sim-playtest-k7c-test.js",
  "sim-playtest-k7d-test.js",
  "sim-playtest-k7e-test.js",
  "sim-playtest-c1-test.js",
  "sim-playtest-c2-test.js",
  "sim-playtest-h1-test.js",
  "sim-playtest-w1-test.js",
  "sim-playtest-jy-test.js",
  "sim-playtest-ig-test.js",
  "sim-playtest-vr-test.js",
  "sim-playtest-vn-test.js",
  "sim-playtest-vren-commander-test.js",
  "sim-part-storm-test.js",
  "sim-part-keyword-test.js",
  "sim-part-keyword-p39-test.js",
  "sim-part-keyword-k1-test.js",
  "sim-part-keyword-p39b-test.js",
  "sim-part-keyword-p40-test.js",
  "sim-part-keyword-p49-test.js",
  "sim-part-keyword-p51-test.js",
  "sim-part-keyword-p51b-test.js",
  "sim-part-keyword-p40b-test.js",
  "sim-part-keyword-p52-test.js",
  "sim-part-keyword-k4-test.js",
  "sim-part-keyword-p38b-test.js",
  "sim-part-keyword-p50-test.js",
  "sim-part-copy_spell-whose-test.js",
  "sim-part-free-condition-ai-test.js",
  "sim-playtest-rh-test.js",
  "playtest-lock-test.js",
  "playtest-reading-check-test.js",
  "sim-playtest-mu-test.js",
  "sim-playtest-ko-test.js",
  "sim-playtest-sy-test.js",
  "sim-playtest-vo-test.js",
  "sim-playtest-wz-test.js",
  "sim-playtest-talrand-test.js",
  "sim-playtest-chulane-test.js",
  "sim-playtest-xy-test.js",
  "sim-playtest-om-test.js",
  "sim-playtest-mr-test.js",
  "sim-playtest-ed-test.js",
  "sim-playtest-bf-test.js",
  "sim-playtest-sonnet-a-test.js",
  "sim-playtest-sonnet-b-test.js",
  "sim-tilde-test.js",
  "sim-unread-test.js",
  "live-play-test.js",
  "playtest-vs-ai-test.js",
  "playtest-deck-check-test.js",
  "playtest-coverage-test.js",
  "sim-playtest-tl-test.js",
  "sim-part-add_mana-colours-test.js",
  "sim-part-add_mana-test.js",
  "sim-part-pump-test.js scripts/fixtures/parts/pump.json",
  "sim-part-pump-test.js scripts/fixtures/parts/lock-witness.json",
  "sim-part-modal-legal-test.js",
  "sim-part-modal-test.js",
  "sim-part-optional-test.js",
  "sim-part-branch-test.js",
  "sim-part-conditions-test.js",
  "sim-part-filter-test.js",
  "sim-part-exile-test.js scripts/fixtures/parts/exile.json",
  "sim-part-reanimate-test.js scripts/fixtures/parts/reanimate.json",
  "sim-part-destroy-test.js scripts/fixtures/parts/destroy.json",
  "sim-part-remove_counter-test.js scripts/fixtures/parts/remove_counter.json",
  "sim-part-repeat_for_each-test.js scripts/fixtures/parts/repeat_for_each.json",
  "sim-part-fight-test.js scripts/fixtures/parts/fight.json",
  "sim-part-reveal-test.js",   // P45 reveal + look_at
  "sim-part-mill-test.js scripts/fixtures/parts/mill.json",   // P46 mill, scry, surveil
  "sim-part-proliferate-test.js scripts/fixtures/parts/proliferate.json",
  "sim-part-goad-test.js scripts/fixtures/parts/goad.json",
  "sim-part-attach-test.js scripts/fixtures/parts/attach.json",
  "sim-part-gain_control-test.js scripts/fixtures/parts/gain_control.json",
  "sim-part-copy-test.js scripts/fixtures/parts/copy.json",
  "sim-part-skip_step-test.js scripts/fixtures/parts/skip_step.json",
  "sim-part-extra_turn-test.js scripts/fixtures/parts/extra_turn.json",
  "sim-part-monarch-test.js scripts/fixtures/parts/become_monarch.json",
  "sim-part-monarch-test.js scripts/fixtures/parts/take_initiative.json",
  "sim-part-coin-die-test.js scripts/fixtures/parts/flip_coin.json",
  "sim-part-coin-die-test.js scripts/fixtures/parts/roll_die.json",
  "sim-part-extra_combat-test.js",
  "sim-part-lose_game-test.js scripts/fixtures/parts/lose_game.json",
  "sim-part-lose_game-test.js scripts/fixtures/parts/win_game.json",
  "sim-part-lose_game-test.js scripts/fixtures/parts/cant_lose.json",
  "sim-part-lose_game-test.js scripts/fixtures/parts/monstrosity.json",
  "sim-part-lose_game-test.js scripts/fixtures/parts/explore.json",
  "sim-fix5-test.js",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_infusion.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_vivid.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_repartee.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_celebration.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_opus.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_kinship.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_flurry.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_cohort.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_pack_tactics.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_fateful_hour.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_valiant.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_renew.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_rampage.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_annihilator.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_afterlife.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_hideaway.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_dethrone.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_training.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_enlist.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_for_mirrodin.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_ingest.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_spectacle.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_escalate.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_casualty.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_addendum.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_spree.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_harmonize.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_reinforce.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_recruit.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_conspire.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_airbend.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_reconfigure.json",
  "sim-part-k8-test.js scripts/fixtures/parts/keyword_waterbend.json",
  "sim-part-p55-test.js scripts/fixtures/parts/keyword_explore.json",
  "sim-part-p55-test.js scripts/fixtures/parts/keyword_toxic.json",
  "sim-part-p55-test.js scripts/fixtures/parts/keyword_ninjutsu.json",
  "sim-part-p55-test.js scripts/fixtures/parts/keyword_rebound.json",
  "sim-part-p55-test.js scripts/fixtures/parts/keyword_double.json",
  "sim-part-p55-test.js scripts/fixtures/parts/extra_trigger.json",
  "sim-part-p55-test.js scripts/fixtures/parts/attack_who.json",
  "sim-part-event_player-test.js",
  "sim-part-ability_cut-test.js",
  "sim-part-p55-test.js scripts/fixtures/parts/keyword_exert.json",
  "sim-part-p55-test.js scripts/fixtures/parts/keyword_exalted.json",
  "sim-part-p55-test.js scripts/fixtures/parts/keyword_shroud.json",
  "sim-part-p55-test.js scripts/fixtures/parts/keyword_storm.json",
  "sim-part-k7-test.js scripts/fixtures/parts/keyword_cipher.json",
  "sim-part-k7-test.js scripts/fixtures/parts/keyword_freerunning.json",
  "sim-part-k7-test.js scripts/fixtures/parts/keyword_blight.json",
  "sim-part-k6-test.js scripts/fixtures/parts/keyword_miracle.json",
  "sim-part-k6-test.js scripts/fixtures/parts/keyword_dredge.json",
  "sim-part-k6-test.js scripts/fixtures/parts/keyword_max_speed.json",
  "sim-part-k6-test.js scripts/fixtures/parts/keyword_sneak.json",
  "sim-part-k6-test.js scripts/fixtures/parts/keyword_mayhem.json",
  "sim-part-k6-test.js scripts/fixtures/parts/keyword_mutate.json",
  "sim-part-k6-test.js scripts/fixtures/parts/trigger_mutates.json",
  "sim-part-k6-test.js scripts/fixtures/parts/keyword_start_your_engines!.json",
  "sim-part-k6-test.js scripts/fixtures/parts/keyword_umbra_armor.json",
  "sim-part-k6-test.js scripts/fixtures/parts/keyword_battle_cry.json",
  "sim-part-k6-test.js scripts/fixtures/parts/keyword_retrace.json",
  "sim-part-k6-test.js scripts/fixtures/parts/keyword_fuse.json",
  "sim-part-k6-test.js scripts/fixtures/parts/keyword_assist.json",
  "sim-part-k6-test.js scripts/fixtures/parts/keyword_replicate.json",
  "sim-part-k6-test.js scripts/fixtures/parts/keyword_eternalize.json",
  "sim-part-k6-test.js scripts/fixtures/parts/keyword_boast.json",
  "sim-part-k6-test.js scripts/fixtures/parts/keyword_bloodrush.json",
  "sim-part-k5-test.js scripts/fixtures/parts/keyword_split_second.json",
  "sim-part-poola-test.js scripts/fixtures/parts/keyword_parley.json",
  "sim-part-poola-test.js scripts/fixtures/parts/keyword_radiance.json",
  "sim-part-poola-test.js scripts/fixtures/parts/keyword_behold.json",
  "sim-part-poola-test.js scripts/fixtures/parts/keyword_disappear.json",
  "sim-part-poola-test.js scripts/fixtures/parts/keyword_battlefront.json",
  "sim-part-poola-test.js scripts/fixtures/parts/keyword_increment.json",
  "sim-part-poola-test.js scripts/fixtures/parts/keyword_join_forces.json",
  "sim-part-poola-test.js scripts/fixtures/parts/keyword_amplify.json",
  "sim-part-poola-test.js scripts/fixtures/parts/keyword_ripple.json",
  "sim-part-poola-test.js scripts/fixtures/parts/keyword_impending.json",
  "sim-part-poola-test.js scripts/fixtures/parts/keyword_awaken.json",
  "sim-part-poola-test.js scripts/fixtures/parts/keyword_demonstrate.json",
  "sim-part-poola-test.js scripts/fixtures/parts/keyword_champion.json",
  "sim-part-poola-test.js scripts/fixtures/parts/keyword_surge.json",
  "sim-part-poola-test.js scripts/fixtures/parts/keyword_haunt.json",
  "sim-part-poola-test.js scripts/fixtures/parts/keyword_web_slinging.json",
  "sim-part-poola-test.js scripts/fixtures/parts/keyword_beam_me_up.json",
  "sim-part-poola-test.js scripts/fixtures/parts/keyword_undaunted.json",
  "sim-part-poola-test.js scripts/fixtures/parts/keyword_tempting_offer.json",
  "sim-part-poola-test.js scripts/fixtures/parts/keyword_epic.json",
  "sim-part-poola-test.js scripts/fixtures/parts/keyword_demonstrate.json",
  "sim-part-k5-test.js scripts/fixtures/parts/keyword_vanishing.json",
  "sim-part-k5-test.js scripts/fixtures/parts/keyword_soulbond.json",
  "sim-part-k5-test.js scripts/fixtures/parts/keyword_ascend.json",
  "sim-part-k5-test.js scripts/fixtures/parts/keyword_bargain.json",
  "sim-part-k5-test.js scripts/fixtures/parts/keyword_choose_a_background.json",
  "sim-part-k5-test.js scripts/fixtures/parts/keyword_strange_new_worlds.json",
  "sim-part-k5-test.js scripts/fixtures/parts/trigger_exploits.json",
  "sim-part-k5-test.js scripts/fixtures/parts/trigger_mill.json",
  "sim-part-k5-test.js scripts/fixtures/parts/keyword_skulk.json",
  "sim-part-k5-test.js scripts/fixtures/parts/keyword_unleash.json",
  "sim-part-k5-test.js scripts/fixtures/parts/keyword_afflict.json",
  "sim-part-k5-test.js scripts/fixtures/parts/keyword_graft.json",
  "sim-part-k5-test.js scripts/fixtures/parts/keyword_scavenge.json",
  "sim-part-k5-test.js scripts/fixtures/parts/keyword_transmute.json",
  "sim-part-k5-test.js scripts/fixtures/parts/keyword_tribute.json",
  "sim-part-k5-test.js scripts/fixtures/parts/keyword_seek_out.json",
  "sim-part-k5-test.js scripts/fixtures/parts/keyword_jump.json",
  "sim-part-k5-test.js scripts/fixtures/parts/trigger_attack_k5.json",
  "sim-part-k5-test.js scripts/fixtures/parts/branch_the_player.json",
  "sim-part-k5-test.js scripts/fixtures/parts/branch_die_exile.json",
  "sim-part-k5-test.js scripts/fixtures/parts/branch_cumulative_upkeep.json",
  "sim-part-k5-test.js scripts/fixtures/parts/branch_unless_pay.json",
  "sim-part-k5-test.js scripts/fixtures/parts/branch_hand_difference.json",
  "sim-part-p55-test.js scripts/fixtures/parts/keyword_extort.json",
  "sim-part-p55-test.js scripts/fixtures/parts/keyword_myriad.json",
  "sim-part-p55-test.js scripts/fixtures/parts/keyword_devour.json",
  "sim-part-p55-test.js scripts/fixtures/parts/keyword_living_weapon.json",
  "sim-part-p55-test.js scripts/fixtures/parts/keyword_mentor.json",
  "sim-part-p55-test.js scripts/fixtures/parts/keyword_bolster.json",
  "sim-part-p55-test.js scripts/fixtures/parts/keyword_support.json",
  "sim-part-p55-test.js scripts/fixtures/parts/keyword_adapt.json",
  "sim-part-p55-test.js scripts/fixtures/parts/keyword_populate.json",
  "sim-part-keyword-k2-test.js scripts/fixtures/parts/keyword_dash.json",
  "sim-part-keyword-k2-test.js scripts/fixtures/parts/keyword_blitz.json",
  "sim-part-keyword-k2-test.js scripts/fixtures/parts/keyword_embalm.json",
  "sim-part-keyword-k2-test.js scripts/fixtures/parts/keyword_encore.json",
  "sim-part-keyword-k2-test.js scripts/fixtures/parts/keyword_disturb.json",
  "sim-part-keyword-k2-test.js scripts/fixtures/parts/keyword_escape.json",
  "sim-part-keyword-k2-test.js scripts/fixtures/parts/keyword_overload.json",
  "sim-part-keyword-k2-test.js scripts/fixtures/parts/keyword_entwine.json",
  "sim-part-keyword-k2-test.js scripts/fixtures/parts/keyword_splice.json",
  "sim-part-venture-test.js scripts/fixtures/parts/venture.json",
  "sim-part-venture-test.js scripts/fixtures/parts/phase_out.json",
  "sim-part-targets-test.js",
  "sim-part-counter-copy-test.js scripts/fixtures/parts/counter_spell.json",
  "sim-part-counter-copy-test.js scripts/fixtures/parts/copy_spell.json",
  "sim-part-sacrifice_forced-test.js scripts/fixtures/parts/sacrifice_forced.json",
  "sim-part-discard-test.js scripts/fixtures/parts/discard.json",
  "sim-part-play_from_zone-test.js scripts/fixtures/parts/play_from_zone.json",
  "sim-part-draw-test.js",
  "sim-part-restriction-test.js",
  "sim-part-card_restriction-test.js",
  "sim-part-card_block-test.js",
  "sim-part-card_cast-test.js",
  "sim-part-card_attack-test.js",
  "sim-part-restriction_other-test.js",
  "sim-part-restriction_effect-test.js",
  "sim-part-choose-test.js",
  "sim-part-damage-test.js scripts/fixtures/parts/damage.json",
  "sim-part-grant_keyword-2-test.js",
  "sim-part-grant_keyword-3-test.js",
  "sim-part-activated-test.js",
  "sim-part-trigger_etb-test.js",
  "sim-part-trigger_cast_spell-test.js",
  "sim-part-trigger_step-test.js",
  "sim-part-trigger_landfall-test.js",
  "sim-part-ability_word-test.js",
  "sim-part-p47-test.js",
  "sim-part-trigger_becomes_target-test.js",
  "sim-part-trigger_draw-test.js",
  "sim-part-trigger_tap-test.js",
  "sim-part-trigger_life-test.js",
  "sim-part-trigger_discard-test.js",
  "sim-part-trigger_counter_placed-test.js",   // P31e
  "sim-part-trigger_leaves_graveyard-test.js",   // P31e
  "sim-part-trigger_becomes_monstrous-test.js",   // P31e
  "sim-part-trigger_plotted-test.js",   // P31e
  "sim-part-trigger_searches_library-test.js",   // P31e
  "sim-part-trigger_p31f-test.js",   // P31f: token_created, exiled, activates_ability, shuffles, turn_ends
  "sim-part-trigger_state_trigger-test.js",   // P31g: state_trigger (603.8 states, end of combat, day/night, Eerie)
  "sim-part-trigger_state_trigger-p31i-test.js",   // P31i: state_trigger heads of other events (monarch, the Ring, dice, coin flips, dungeons)
  "sim-part-trigger_delayed-test.js",   // P31h: delayed "your next upkeep" / "the next end step" (read/trigger_phase.js rd.delayed, Game#armStep)
  "sim-part-trigger_gy-test.js",      // P31j (D14): "if this card is in your graveyard" triggers work from the graveyard only (cards.js rec.gy)
  "sim-part-filter_combat-test.js",   // P31j (D13): "attacking" / "blocking" held as tapped: true read as combat (read/filter.js rdCombat)
  "sim-part-trigger_commits_crime-test.js",   // P31e
  "sim-part-trigger_main_phase-test.js",   // P31e
  "sim-part-trigger_leave-test.js",
  "sim-part-trigger_attack-test.js",
  "sim-part-trigger_damage-test.js",
  "sim-part-life-test.js scripts/fixtures/parts/life.json",
  "sim-part-search_library-test.js scripts/fixtures/parts/search_library.json",
  "sim-part-named-cost-gy-exile-test.js",
  "sim-playtest-ai-survival-block-test.js",
  "sim-playtest-final-combat-test.js",
  "sim-playtest-old-gaps-test.js",
  "sim-playtest-max-hand-test.js",
  "sim-part-pump-host-test.js",
  "sim-playtest-ascend-spell-test.js",
  "sim-playtest-token-cashin-test.js",
  "sim-part-keyword-cascade-test.js",
  "sim-part-keyword-suspend-test.js",
  "sim-part-keyword-suspect-test.js",
  "sim-part-keyword-melee-test.js",
  "sim-part-keyword-undaunted-test.js",
  "sim-part-keyword-phasing-test.js",
  "sim-part-keyword-rampage-test.js",
  "sim-part-keyword-poisonous-test.js",
  "sim-part-keyword-storm-test.js",
  "sim-part-keyword-outlast-test.js",
  "sim-part-keyword-unearth-test.js",
  "sim-part-keyword-vanishing-test.js",
  "sim-part-keyword-flashback-test.js",
  "sim-part-keyword-firebending-test.js",
  "sim-part-keyword-plot-test.js",
  "sim-part-keyword-convoke-test.js",
  "sim-part-keyword-equip-test.js",
  "sim-part-keyword-protplayer-test.js",
  "sim-playtest-scute-test.js",
  "sim-part-pitch-cost-ai-test.js",
  "sim-part-replacement-test.js",
  "sim-part-grant_ability-test.js",
  "sim-part-cost-test.js scripts/fixtures/parts/cost.json",
];

// Started first, so the longest scripts overlap with everything else instead of running last.
const SLOW = ["live-play-test.js", "sim-kernel-test.js", "playtest-vs-ai-test.js", "playtest-deck-check-test.js", "playtest-coverage-test.js"];

module.exports = { TESTS };
if (require.main !== module) return;

const args = process.argv.slice(2);
const flags = new Set(args.filter(a => a.startsWith("--")));
const words = args.filter(a => !a.startsWith("--"));
const unknown = [...flags].filter(f => !["--verbose", "--serial", "--list"].includes(f));
if (unknown.length) { console.error("Unknown option: " + unknown.join(", ")); process.exit(2); }

let tests = TESTS.filter(t => !words.length || words.some(w => t.includes(w)));
if (!tests.length) { console.error("No test script matches: " + words.join(", ")); process.exit(2); }
if (flags.has("--list")) { console.log(tests.join("\n")); process.exit(0); }

const slowRank = t => { const i = SLOW.indexOf(t.split(" ")[0]); return i < 0 ? SLOW.length : i; };
const queue = tests.map((t, i) => ({ t, i })).sort((a, b) => slowRank(a.t) - slowRank(b.t) || a.i - b.i).map(x => x.t);
const jobs = flags.has("--serial") ? 1 : Math.max(1, Math.min(queue.length, +process.env.TEST_JOBS || os.cpus().length));
const secs = ms => (ms / 1000).toFixed(1) + "s";

function run(test) {
  return new Promise(resolve => {
    const [file, ...rest] = test.split(" ");
    const started = Date.now();
    const chunks = [];
    const child = spawn(process.execPath, [path.join(__dirname, file), ...rest], { cwd: path.join(__dirname, ".."), stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.on("data", d => chunks.push(d));
    child.stderr.on("data", d => chunks.push(d));
    child.on("error", err => resolve({ test, ok: false, ms: Date.now() - started, output: String(err), why: "could not start" }));
    child.on("close", (code, signal) => resolve({ test, ok: code === 0, ms: Date.now() - started, output: Buffer.concat(chunks).toString("utf8"), why: signal ? "killed by " + signal : "exit " + code }));
  });
}

(async () => {
  const started = Date.now();
  const results = [];
  const worker = async () => { while (queue.length) results.push(await run(queue.shift())); };
  await Promise.all(Array.from({ length: jobs }, worker));
  results.sort((a, b) => tests.indexOf(a.test) - tests.indexOf(b.test));

  const failed = results.filter(r => !r.ok);
  for (const r of results) {
    if (r.ok && !flags.has("--verbose")) continue;
    console.log("\n" + "=".repeat(8) + " " + (r.ok ? "PASS" : "FAIL") + " " + r.test + " (" + (r.ok ? secs(r.ms) : r.why + ", " + secs(r.ms)) + ") " + "=".repeat(8));
    console.log(r.output.trimEnd());
  }
  const slowest = results.slice().sort((a, b) => b.ms - a.ms).slice(0, 3).filter(r => r.ms >= 1000).map(r => r.test.split(" ")[0] + " " + secs(r.ms));
  const tail = " in " + secs(Date.now() - started) + " (" + jobs + " at a time)" + (slowest.length ? "; slowest: " + slowest.join(", ") : "");
  if (failed.length) {
    console.log("\nFAILED " + failed.length + " of " + results.length + " test scripts" + tail);
    for (const r of failed) console.log("  " + r.test);
    process.exit(1);
  }
  console.log("PASSED all " + results.length + " test scripts" + tail);
})();
