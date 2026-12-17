-- 021b: first fill of the summary tables. STEP 2 of 4, run after 021a. Re-running is harmless.
-- Saves made while it runs wait for it (a few seconds). No UNDO needed (it only fills the tables of 021a).
select private.bc_tinh_lai();
analyze private.bc_xk;
analyze private.bc_ct;
select * from private.bc_kiem(); -- expected: lech = 0 in both rows
