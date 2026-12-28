// Every sentence that says something is wrong falls in one of these: a picture and a few words that
// are seen, and the sentence itself kept under "Details". As marketing sorted them (TEXTS-short.md).
const KINDS = {
  sh_a_missing: ['speaker', 'sound_computer_denied sound_computer_denied_theirs sound_computer_deaf sound_computer_deaf_theirs fault_computer app_computerDenied'],
  sh_a_maybe: ['speaker', 'sound_computer_maybe sound_computer_unsure live_computer_silent new_stillSilent new_stillSilent_theirs new_stillNoSound new_notYet new_notYetHelp new_noSound'],
  sh_a_lost: ['speaker', 'sound_computer_lost'],
  sh_a_after: ['speaker', 'live_missing_computer live_why_no_computer_sound live_ended_silent new_afterSilent'],
  sh_b_missing: ['mic', 'fault_mic app_micOnlyOthers new_micUnset'],
  sh_b_silent: ['mic', 'sound_mic_silent'],
  sh_b_lid: ['mic', 'new_lid'],
  sh_b_after: ['mic', 'live_missing_microphone live_why_no_microphone'],
  sh_b_nothing: ['mic', 'sound_computer_denied_alone sound_computer_denied_alone_theirs sound_computer_waiting_alone sound_computer_lost_alone'],
  sh_c_start: ['disk', 'live_fail_disk_full live_note_soundDisk live_fail_notSaved live_saves_notSaved live_note_languageNotSaved'],
  sh_c_need: ['disk', 'live_fail_noSpace'],
  sh_c_stopped: ['disk', 'live_rec_stopped live_unrecorded fault_room'],
  sh_c_lines: ['disk', 'live_unsaved_lines fault_lines'],
  sh_c_waiting: ['disk', 'live_rec_waiting live_rec_waiting_own live_rec_held live_rec_held_own fault_held new_clearUnsaved new_restartUnsaved'],
  sh_d_none: ['save', 'live_rec_none live_rec_before_none live_unsaved live_unsaved_own fault_lost live_noAudio'],
  sh_d_part: ['save', 'live_rec_part live_rec_part_at live_rec_upto live_copy_part'],
  sh_d_copy: ['save', 'live_in_copy'],
  sh_d_text: ['save', 'live_incomplete recordMayLack'],
  sh_d_ended: ['stop', 'fault_cut fault_ended'],
  sh_e_reach: ['offline', 'live_fail_noAnswer live_start_failed fault_start live_fail_not_ready live_fail_pair_file live_fail_proof live_fail_impostor live_untrusted live_fail_already_connected live_fail_already_connected_theirs live_fail_asking live_fail_asking_theirs live_fail_taken live_fail_not_now new_restartStuck'],
  sh_e_maybe: ['offline', 'live_lost live_quiet live_quietShort live_doubt new_lostApp fault_away'],
  sh_e_allow: ['offline', 'live_fail_pairDenied live_fail_turned_off live_fail_pairExpired live_note_revoked live_note_disconnected'],
  sh_e_disc: ['offline', 'live_note_disconnected_recording new_oldMeeting'],
  sh_f_start: ['warn', 'live_unstarted live_note_notStarted live_fail_capture_unavailable live_note_soundFailed'],
  sh_f_busy: ['warn', 'live_fail_startNotNow live_note_ownMeeting'],
  sh_f_switch: ['warn', 'live_note_soundChanged live_note_soundUnknown'],
  sh_g_download: ['download', 'live_fail_offline live_fail_unavailable live_models_failed'],
  sh_g_file: ['download', 'live_fail_checksum live_fail_signature live_fail_notDeban live_fail_insecure'],
  sh_g_old: ['download', 'live_oldApp live_fail_unsupported live_noApp'],
  sh_g_desktop: ['download', 'live_oldApp_theirs live_fail_unsupported_theirs new_reasonNewer_theirs'],
  sh_g_plugin: ['info', 'new_reasonNewer'],
  sh_g_model: ['download', 'live_models_load'],
  sh_h_data: ['warn', 'new_reasonDamaged new_reasonOpen new_reasonBackup new_reasonBackupSpace new_reasonUnknown'],
  sh_h_gone: ['warn', 'live_note_gone'],
  sh_h_delete: ['warn', 'live_fail_busy new_clearFinishing new_clearAppOpen'],
  sh_h_running: ['warn', 'live_fail_running'],
  sh_i_still: ['question', 'fault_still'],
  sh_h_other: ['warn', 'live_fail_other live_act_failed live_fail_disconnect new_restartAppOpen'],
  sh_f_language: ['warn', 'live_note_pickLanguage'],
  sh_f_check: ['warn', 'live_note_checkLanguage live_note_languageElsewhere'],
  sh_i_quit: ['download', 'live_note_updateOpened'],
  sh_i_update: ['download', 'live_note_updateBusy live_note_updateFailed live_note_updateNoSpace'],
  // A question the system is asking is waited for.
  s_waitingAllow: ['info', 'sound_computer_waiting']
}

const BY_KEY = new Map(Object.entries(KINDS).flatMap(([short, [picture, keys]]) => keys.split(' ').map((key) => [key, { short, picture }])))

// Of a meeting that ended short of something, by why.
export const kindOf = (key) =>
  BY_KEY.get(key) ?? (key.startsWith('live_why_') ? { short: 'sh_d_text', picture: 'save' } : { short: 'sh_h_other', picture: 'warn' })

export const SORTED = [...BY_KEY.keys()]
