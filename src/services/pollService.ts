import { supabase } from '../lib/supabase'

export interface PollOption {
  id: string
  label: string
  url: string | null
  votes: number | null
}

interface PollEditor {
  editor: string
  at: string
}

export interface PollEdit extends PollEditor {
  revision: number
  changes: string[]
}

export interface MemberPoll {
  id: string
  title: string
  allowMultiple: boolean
  revision: number
  lastEdit: PollEditor | null
  options: PollOption[]
  myOptions: string[]
}

export interface PollBoard {
  enabled: boolean
  roundId: string | null
  closedAt: string | null
  polls: MemberPoll[]
}

export type PollRoundAction = 'enable' | 'disable' | 'close' | 'new'

export interface PollInput {
  id: string | null
  revision: number | null
  title: string
  multiple: boolean
  options: { id: string | null; label: string; url: string }[]
}

export async function pollsAvailable(): Promise<boolean> {
  const { data, error } = await supabase.rpc('member_polls_available')
  if (error) throw new Error(error.message)
  return data === true
}

export async function loadPollBoard(): Promise<PollBoard> {
  const { data, error } = await supabase.rpc('member_poll_board')
  if (error) throw new Error(error.message)
  return data as PollBoard
}

export async function updatePollRound(action: PollRoundAction, roundId: string | null) {
  const { error } = await supabase.rpc('manage_member_poll_round', { p_action: action, p_round_id: roundId })
  if (error) throw new Error(error.message)
}

export async function savePoll(roundId: string, poll: PollInput): Promise<string> {
  const { data, error } = await supabase.rpc('save_member_poll', {
    p_round_id: roundId, p_poll_id: poll.id, p_revision: poll.revision,
    p_title: poll.title, p_url: null, p_options: poll.options, p_allow_multiple: poll.multiple,
  })
  if (error) throw new Error(error.message)
  return data as string
}

export async function deletePoll(pollId: string, revision: number) {
  const { error } = await supabase.rpc('delete_member_poll', { p_poll_id: pollId, p_revision: revision })
  if (error) throw new Error(error.message)
}

export async function loadPollHistory(pollId: string): Promise<PollEdit[]> {
  const { data, error } = await supabase.rpc('member_poll_history', { p_poll_id: pollId })
  if (error) throw new Error(error.message)
  return data as PollEdit[]
}

export async function savePollVote(poll: MemberPoll, options: string[]) {
  const { error } = await supabase.rpc('vote_member_poll_reviewed', {
    p_poll_id: poll.id, p_option_ids: options, p_revision: poll.revision,
  })
  if (error) throw new Error(error.message)
}

export function pollWinners(poll: MemberPoll): PollOption[] {
  const highest = Math.max(0, ...poll.options.map(option => option.votes ?? 0))
  return highest ? poll.options.filter(option => option.votes === highest) : []
}
