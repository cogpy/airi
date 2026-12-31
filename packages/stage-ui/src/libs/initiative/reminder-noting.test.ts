import { describe, expect, it } from 'vitest'

import { describeRemindersForPrompt, parseReminderNote, reminderNotingConversation } from './reminder-noting'

const MINUTE = 60_000

describe('reminderNotingConversation', () => {
  it('gives the model the local time and the remark', () => {
    const conversation = reminderNotingConversation('remind me to call mum at nine', new Date(2026, 0, 5, 8, 30).getTime())
    const [instructions, remark] = conversation.turns

    expect(JSON.stringify(instructions)).toContain('Monday, 5 January 2026, 08:30')
    expect(JSON.stringify(instructions)).toContain('reply with: none')
    expect(JSON.stringify(remark)).toContain('remind me to call mum at nine')
  })
})

describe('parseReminderNote', () => {
  it('reads the minutes and what to remind of', () => {
    expect(parseReminderNote('30 | take the pizza out')).toEqual({ what: 'take the pizza out', minutesFromNow: 30 })
    expect(parseReminderNote('"90" | "Call Mum."\nmore text')).toEqual({ what: 'call mum', minutesFromNow: 90 })
  })

  it('reads none, or a reply in another form, as no reminder', () => {
    expect(parseReminderNote('none')).toBeUndefined()
    expect(parseReminderNote('None.')).toBeUndefined()
    expect(parseReminderNote('Sure, I will remind you!')).toBeUndefined()
    expect(parseReminderNote('30 | none')).toBeUndefined()
    expect(parseReminderNote('soon | call mum')).toBeUndefined()
  })

  it('refuses a time that is not ahead', () => {
    expect(parseReminderNote('0 | call mum')).toBeUndefined()
    expect(parseReminderNote('-5 | call mum')).toBeUndefined()
  })

  it('reads a long run of quotes in linear time', () => {
    expect(parseReminderNote(`30 | ${'"'.repeat(50_000)}call mum${'"'.repeat(50_000)}`)).toEqual({ what: 'call mum', minutesFromNow: 30 })
  })
})

describe('describeRemindersForPrompt', () => {
  it('says that she keeps reminders, also when she holds none', () => {
    const line = describeRemindersForPrompt([], 0)

    expect(line).toContain('You keep reminders for the user.')
    expect(line).not.toContain('Reminders you hold now')
  })

  it('lists the reminders she holds, the soonest first', () => {
    const line = describeRemindersForPrompt([
      { id: 'r2', what: 'call mum', dueAt: 120 * MINUTE, notedAt: 0 },
      { id: 'r1', what: 'take the pizza out', dueAt: 30 * MINUTE, notedAt: 0 },
    ], 0)

    expect(line).toContain('Reminders you hold now:\n- in 30 minutes: "take the pizza out"\n- in about 2 hours: "call mum"')
  })

  it('marks a reminder whose time has come', () => {
    expect(describeRemindersForPrompt([{ id: 'r1', what: 'call mum', dueAt: 0, notedAt: 0 }], MINUTE)).toContain('- due now: "call mum"')
  })

  it('lists at most five', () => {
    const reminders = Array.from({ length: 8 }, (_, index) => ({ id: `r${index}`, what: `thing ${index}`, dueAt: (index + 1) * MINUTE, notedAt: 0 }))

    expect(describeRemindersForPrompt(reminders, 0).split('\n').filter(line => line.startsWith('- '))).toHaveLength(5)
  })
})
