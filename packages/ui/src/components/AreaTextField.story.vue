<script setup lang="ts">
import StoryMatrix from '../stories/StoryMatrix.vue';
import AreaTextField from './AreaTextField.vue';
</script>

<template>
  <Story title="TextField">
    <Variant title="States">
      <StoryMatrix v-slot="{ t }">
        <AreaTextField
          :label="t.email"
          type="email"
          :supporting-text="t.emailHelp"
          required
          class="w-72"
        />
        <AreaTextField
          :label="t.email"
          type="email"
          model-value="ada@area.dev"
          :error="t.emailError"
          class="w-72"
        />
        <AreaTextField :label="t.email" disabled class="w-72" />
      </StoryMatrix>
    </Variant>
    <Variant title="Kinds">
      <StoryMatrix v-slot="{ t }">
        <AreaTextField :label="t.email" multiline class="w-72" />
        <AreaTextField :label="t.email" type="number" :min="0" class="w-72" />
        <AreaTextField :label="t.email" type="datetime-local" class="w-72" />
      </StoryMatrix>
    </Variant>
  </Story>
</template>
