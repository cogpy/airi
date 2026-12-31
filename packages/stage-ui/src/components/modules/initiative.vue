<script setup lang="ts">
import type { AiriInitiativeSettings } from '../../stores/modules/initiative'

import { createDefaultInitiativeConfig } from '@proj-airi/cognitive-airicog/initiative'
import { Callout, FieldCheckbox, FieldRange } from '@proj-airi/ui'
import { storeToRefs } from 'pinia'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import { useAiriCardStore } from '../../stores/modules/airi-card'
import { useInitiativeStore } from '../../stores/modules/initiative'

const { t } = useI18n()
const cardStore = useAiriCardStore()
const { activeCard, activeCardId } = storeToRefs(cardStore)
const initiativeStore = useInitiativeStore()

const settings = computed<AiriInitiativeSettings>(() => activeCard.value?.extensions?.airi?.modules?.initiative ?? {})

/**
 * One switch for one card setting. The settings live on the active Character
 * Card, so each write goes through the card store's synchronized action.
 */
function cardSetting<K extends keyof AiriInitiativeSettings>(key: K, fallback: NonNullable<AiriInitiativeSettings[K]>) {
  return computed({
    get: () => settings.value[key] ?? fallback,
    set: (value: NonNullable<AiriInitiativeSettings[K]>) => {
      void cardStore.updateActiveCardInitiative({ [key]: value })
    },
  })
}

const enabled = cardSetting('enabled', false)
const threshold = cardSetting('threshold', createDefaultInitiativeConfig().threshold)
const adapt = cardSetting('adapt', false)
const nameTopics = cardSetting('nameTopics', false)
const reflect = cardSetting('reflect', false)
const yieldWhenInterrupted = cardSetting('yieldWhenInterrupted', false)
const converseWithAgents = cardSetting('converseWithAgents', false)
const moodTempo = cardSetting('moodTempo', false)
const muse = cardSetting('muse', false)
const spontaneous = cardSetting('spontaneous', false)
const followUp = cardSetting('followUp', false)
const socialMood = cardSetting('socialMood', false)
const greetOnReturn = cardSetting('greetOnReturn', false)
const anticipate = cardSetting('anticipate', false)
const suggestActivities = cardSetting('suggestActivities', false)
const learnRoutine = cardSetting('learnRoutine', false)
const callbacks = cardSetting('callbacks', false)
const opinions = cardSetting('opinions', false)
const empathy = cardSetting('empathy', false)
const lookForward = cardSetting('lookForward', false)
const expectSubjects = cardSetting('expectSubjects', false)
const leadOrFollow = cardSetting('leadOrFollow', false)
const intend = cardSetting('intend', false)
const learnAvailability = cardSetting('learnAvailability', false)
const milestones = cardSetting('milestones', false)
const noticeMood = cardSetting('noticeMood', false)
const remind = cardSetting('remind', false)

/**
 * Turning the setting off also deletes what the character kept on this
 * device. A user who turns it off expects the kept memories to be gone.
 */
const keepMemory = computed({
  get: () => settings.value.keepMemory ?? false,
  set: (value: boolean) => {
    if (!value)
      initiativeStore.dropKeptMemory(activeCardId.value)
    void cardStore.updateActiveCardInitiative({ keepMemory: value })
  },
})

const learned = computed(() => initiativeStore.learnedTemperamentOf(activeCardId.value))
const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 0 })
</script>

<template>
  <div :class="['w-full', 'flex flex-col gap-6']">
    <Callout v-if="!activeCard" theme="orange" :label="t('settings.pages.modules.initiative.no-card')" />

    <template v-else>
      <div :class="['flex flex-col gap-4']">
        <FieldCheckbox
          v-model="enabled"
          :label="t('settings.pages.modules.initiative.enabled.label')"
          :description="t('settings.pages.modules.initiative.enabled.description')"
        />
        <FieldRange
          v-if="enabled"
          v-model.number="threshold"
          :min="0.05"
          :max="0.95"
          :step="0.05"
          :label="t('settings.pages.modules.initiative.threshold.label')"
          :description="t('settings.pages.modules.initiative.threshold.description')"
        />
        <FieldCheckbox
          v-if="enabled"
          v-model="adapt"
          :label="t('settings.pages.modules.initiative.adapt.label')"
          :description="t('settings.pages.modules.initiative.adapt.description')"
        />
        <p v-if="enabled && adapt" :class="['text-sm', 'text-neutral-500 dark:text-neutral-400']">
          {{ learned
            ? t('settings.pages.modules.initiative.adapt.learned', { answered: percent.format(learned.answerRate), factor: learned.thresholdFactor.toFixed(2) })
            : t('settings.pages.modules.initiative.adapt.none') }}
        </p>
        <FieldCheckbox
          v-model="nameTopics"
          :label="t('settings.pages.modules.initiative.name-topics.label')"
          :description="t('settings.pages.modules.initiative.name-topics.description')"
        />
        <FieldCheckbox
          v-model="reflect"
          :label="t('settings.pages.modules.initiative.reflect.label')"
          :description="t('settings.pages.modules.initiative.reflect.description')"
        />
      </div>

      <div :class="['flex flex-col gap-4']">
        <FieldCheckbox
          v-model="yieldWhenInterrupted"
          :label="t('settings.pages.modules.initiative.yield.label')"
          :description="t('settings.pages.modules.initiative.yield.description')"
        />
        <FieldCheckbox
          v-model="converseWithAgents"
          :label="t('settings.pages.modules.initiative.agents.label')"
          :description="t('settings.pages.modules.initiative.agents.description')"
        />
        <FieldCheckbox
          v-model="moodTempo"
          :label="t('settings.pages.modules.initiative.mood-tempo.label')"
          :description="t('settings.pages.modules.initiative.mood-tempo.description')"
        />
        <FieldCheckbox
          v-model="muse"
          :label="t('settings.pages.modules.initiative.muse.label')"
          :description="t('settings.pages.modules.initiative.muse.description')"
        />
        <FieldCheckbox
          v-model="spontaneous"
          :label="t('settings.pages.modules.initiative.spontaneous.label')"
          :description="t('settings.pages.modules.initiative.spontaneous.description')"
        />
        <FieldCheckbox
          v-model="followUp"
          :label="t('settings.pages.modules.initiative.follow-up.label')"
          :description="t('settings.pages.modules.initiative.follow-up.description')"
        />
        <FieldCheckbox
          v-model="socialMood"
          :label="t('settings.pages.modules.initiative.social-mood.label')"
          :description="t('settings.pages.modules.initiative.social-mood.description')"
        />
        <FieldCheckbox
          v-model="keepMemory"
          :label="t('settings.pages.modules.initiative.keep-memory.label')"
          :description="t('settings.pages.modules.initiative.keep-memory.description')"
        />
        <FieldCheckbox
          v-model="greetOnReturn"
          :label="t('settings.pages.modules.initiative.greet-on-return.label')"
          :description="t('settings.pages.modules.initiative.greet-on-return.description')"
        />
        <FieldCheckbox
          v-model="anticipate"
          :label="t('settings.pages.modules.initiative.anticipate.label')"
          :description="t('settings.pages.modules.initiative.anticipate.description')"
        />
        <FieldCheckbox
          v-model="suggestActivities"
          :label="t('settings.pages.modules.initiative.suggest-activities.label')"
          :description="t('settings.pages.modules.initiative.suggest-activities.description')"
        />
        <FieldCheckbox
          v-model="learnRoutine"
          :label="t('settings.pages.modules.initiative.learn-routine.label')"
          :description="t('settings.pages.modules.initiative.learn-routine.description')"
        />
        <FieldCheckbox
          v-model="callbacks"
          :label="t('settings.pages.modules.initiative.callbacks.label')"
          :description="t('settings.pages.modules.initiative.callbacks.description')"
        />
        <FieldCheckbox
          v-model="opinions"
          :label="t('settings.pages.modules.initiative.opinions.label')"
          :description="t('settings.pages.modules.initiative.opinions.description')"
        />
        <FieldCheckbox
          v-model="empathy"
          :label="t('settings.pages.modules.initiative.empathy.label')"
          :description="t('settings.pages.modules.initiative.empathy.description')"
        />
        <FieldCheckbox
          v-model="lookForward"
          :label="t('settings.pages.modules.initiative.look-forward.label')"
          :description="t('settings.pages.modules.initiative.look-forward.description')"
        />
        <FieldCheckbox
          v-model="expectSubjects"
          :label="t('settings.pages.modules.initiative.expect-subjects.label')"
          :description="t('settings.pages.modules.initiative.expect-subjects.description')"
        />
        <FieldCheckbox
          v-model="leadOrFollow"
          :label="t('settings.pages.modules.initiative.lead-or-follow.label')"
          :description="t('settings.pages.modules.initiative.lead-or-follow.description')"
        />
        <FieldCheckbox
          v-model="intend"
          :label="t('settings.pages.modules.initiative.intend.label')"
          :description="t('settings.pages.modules.initiative.intend.description')"
        />
        <FieldCheckbox
          v-model="learnAvailability"
          :label="t('settings.pages.modules.initiative.learn-availability.label')"
          :description="t('settings.pages.modules.initiative.learn-availability.description')"
        />
        <FieldCheckbox
          v-model="milestones"
          :label="t('settings.pages.modules.initiative.milestones.label')"
          :description="t('settings.pages.modules.initiative.milestones.description')"
        />
        <FieldCheckbox
          v-model="noticeMood"
          :label="t('settings.pages.modules.initiative.notice-mood.label')"
          :description="t('settings.pages.modules.initiative.notice-mood.description')"
        />
        <FieldCheckbox
          v-model="remind"
          :label="t('settings.pages.modules.initiative.remind.label')"
          :description="t('settings.pages.modules.initiative.remind.description')"
        />
      </div>
    </template>
  </div>
</template>
