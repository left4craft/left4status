<script lang="ts">
  import Dashboard from '$lib/Dashboard.svelte';
  let { data } = $props();
</script>

{#key data.id}<Dashboard id={data.id} />{/key}
