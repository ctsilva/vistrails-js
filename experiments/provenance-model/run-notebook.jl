# Run one workflow notebook with VisTrailsJL, and print what every module made, as JSON on the last line.
# julia --project=<vistrailsjl>/julia run-notebook.jl <vistrailsjl> <workflow.ipynb> <package.ipynb>...
include(joinpath(ARGS[1], "julia", "src", "VisTrailsJL.jl"))
using .VisTrailsJL
import JSON

for path in ARGS[3:end]
    register_notebook_package!(load_package_from_notebook(path))
end
workflow = parse_workflow_notebook(ARGS[2])
pipeline, modules = build_pipeline_from_workflow(workflow)
outputs, _ = execute_notebook_pipeline(pipeline, workflow; id_to_module=modules)

# A value that is not JSON data has no text, and so no hash
function text(value)
    try
        return JSON.json(value)
    catch
        return nothing
    end
end
result = Dict(id => Dict(port => text(value) for (port, value) in get(outputs, mod.id, Dict())) for (id, mod) in modules)
println()
println(JSON.json(result))
