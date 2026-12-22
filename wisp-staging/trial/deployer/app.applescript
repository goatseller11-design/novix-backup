on run
	set res to POSIX path of (path to resource "deploy.sh")
	set actionName to button returned of (display dialog "Update the private Novix VPS and run browser tests. If verification fails, the previous files are restored." with title "Novix Staging" buttons {"Cancel", "Rollback…", "Deploy & Test"} default button "Deploy & Test" cancel button "Cancel")
	set mode to "deploy"
	if actionName is "Rollback…" then
		display dialog "Restore the checkpoint from the last accepted staging update?" buttons {"Cancel", "Restore"} default button "Cancel" cancel button "Cancel"
		set mode to "rollback"
	end if
	my performAction(res, mode, "")
end run
on open droppedItems
	if (count of droppedItems) is not 1 then return
	set pkg to POSIX path of item 1 of droppedItems
	display dialog "Deploy this local staging update and verify it? " & pkg buttons {"Cancel", "Deploy & Test"} default button "Cancel" cancel button "Cancel"
	my performAction(POSIX path of (path to resource "deploy.sh"), "deploy", pkg)
end open
on performAction(res, mode, pkg)
	try
		with timeout of 850 seconds
			set outcome to do shell script "/bin/bash " & quoted form of res & " " & mode & " " & quoted form of pkg
		end timeout
		display dialog outcome with title "Novix Staging" buttons {"OK"} default button "OK"
	on error reason number n
		if n is not -128 then display alert "Novix staging action did not finish" message reason
	end try
end performAction
