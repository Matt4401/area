<script setup lang="ts">
import StoryMatrix from '../stories/StoryMatrix.vue';
import AreaCheckbox from './AreaCheckbox.vue';
import AreaSwitch from './AreaSwitch.vue';
</script>

<template>
  <Story title="Checkbox and Switch">
    <Variant title="States">
      <StoryMatrix v-slot="{ t }">
        <AreaCheckbox :label="t.remember" />
        <AreaCheckbox :label="t.remember" :model-value="true" />
        <AreaCheckbox :label="t.remember" model-value="indeterminate" />
        <AreaSwitch :label="t.enable" />
        <AreaSwitch :label="t.enable" :model-value="true" />
      </StoryMatrix>
    </Variant>
  </Story>
</template>
