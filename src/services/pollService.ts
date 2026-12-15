import { supabase } from '../lib/supabase'

export interface PollOption {
  id: string
  label: string
  votes: number | null
}

export interface MemberPoll {
  id: string
  title: string
  allowMultiple: boolean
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

export async function createPoll(roundId: string, title: string, options: string[], multiple: boolean): Promise<string> {
  const { data, error } = await supabase.rpc('create_member_poll', {
    p_round_id: roundId, p_title: title, p_options: options, p_allow_multiple: multiple,
  })
  if (error) throw new Error(error.message)
  return data as string
}

export async function savePollVote(pollId: string, options: string[]) {
  const { error } = await supabase.rpc('vote_member_poll', { p_poll_id: pollId, p_option_ids: options })
  if (error) throw new Error(error.message)
}

export function pollWinners(poll: MemberPoll): PollOption[] {
  const highest = Math.max(0, ...poll.options.map(option => option.votes ?? 0))
  return highest ? poll.options.filter(option => option.votes === highest) : []
}
