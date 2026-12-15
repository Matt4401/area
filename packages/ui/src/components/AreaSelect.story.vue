<script setup lang="ts">
import { services } from '../stories/messages';
import StoryMatrix from '../stories/StoryMatrix.vue';
import AreaCombobox from './AreaCombobox.vue';
import AreaSelect from './AreaSelect.vue';
</script>

<template>
  <Story title="Select and Combobox">
    <Variant title="Select">
      <StoryMatrix v-slot="{ t }">
        <AreaSelect :label="t.service" :placeholder="t.choose" :options="services" class="w-72" />
      </StoryMatrix>
    </Variant>
    <Variant title="Combobox">
      <StoryMatrix v-slot="{ t }">
        <AreaCombobox
          :label="t.triggerKey"
          :options="services"
          :empty-text="t.noMatch"
          :toggle-label="t.showKeys"
          class="w-72"
        />
      </StoryMatrix>
    </Variant>
  </Story>
</template>
