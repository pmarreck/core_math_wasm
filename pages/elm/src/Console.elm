module Console exposing (Group, Model, Msg, Output, decoder, initial, update, view)

import Html exposing (Html, button, div, label, option, pre, select, span, text, textarea)
import Html.Attributes as A
import Html.Events as On
import Html.Keyed
import Job exposing (State(..))
import Json.Decode as D exposing (Decoder)
import Json.Encode as E


type alias Group =
    { title : String, choices : List ( String, String ) }


type alias Output =
    { status : Int, out : String, err : String, outSize : Int, errSize : Int, stdout : String, stderr : String }


type alias Model =
    { line : String
    , stdin : String
    , history : List String
    , position : Int
    , draft : String
    , execution : State Output
    , generation : Int
    }


type Msg
    = Arguments String
    | Pick String
    | Stdin String
    | History Int
    | Run
    | Cancel
    | Reset


initial : Model
initial =
    { line = "--scalar cr_sincos 0.5", stdin = "", history = [], position = 0, draft = "", execution = Ready, generation = 0 }


decoder : Decoder Output
decoder =
    D.map7 Output
        (D.field "status" D.int)
        (D.field "out" D.string)
        (D.field "err" D.string)
        (D.field "outSize" D.int)
        (D.field "errSize" D.int)
        (D.field "stdout" D.string)
        (D.field "stderr" D.string)
        |> D.andThen validateOutput


validateOutput : Output -> Decoder Output
validateOutput value =
    if List.member value.status [ 0, 1, 2 ] && validStream value.stdout value.outSize && validStream value.stderr value.errSize then
        D.succeed value

    else
        D.fail "Invalid exit code or stream."


validStream : String -> Int -> Bool
validStream link size =
    (size == 0 && link == "") || (size > 0 && String.startsWith "blob:" link)


update : Int -> Msg -> Model -> ( Model, Maybe E.Value )
update id msg model =
    case msg of
        Arguments line ->
            ( { model | line = line }, Nothing )

        Stdin value ->
            ( { model | stdin = value }, Nothing )

        Pick line ->
            if line == "" then
                ( model, Nothing )

            else
                ( { model | line = line, position = 0 }, Just (Job.send "edit" id E.null) )

        History by ->
            let
                pos : Int
                pos =
                    clamp 0 (List.length model.history) (model.position + by)

                draft : String
                draft =
                    if model.position == 0 then
                        model.line

                    else
                        model.draft

                next : String
                next =
                    List.drop pos (draft :: model.history) |> List.head |> Maybe.withDefault draft
            in
            ( { model | line = next, draft = draft, position = pos }, Just (Job.send "edit" id E.null) )

        Reset ->
            ( { initial | generation = id }, Just (Job.send "reset" id E.null) )

        Cancel ->
            ( { model | execution = Canceled }, Just (Job.send "cancel-cli" id E.null) )

        Run ->
            if Job.busy model.execution then
                ( model, Nothing )

            else
                let
                    history : List String
                    history =
                        if List.head model.history == Just model.line then
                            model.history

                        else
                            List.take 50 (model.line :: model.history)
                in
                ( { model | history = history, position = 0, execution = Running id }
                , Just (Job.send "cli" id (E.object [ ( "line", E.string model.line ), ( "stdin", E.string model.stdin ) ]))
                )


shortcut : String -> Decoder ( Msg, Bool )
shortcut line =
    D.map4
        (\key shift alt composing ->
            if shift || composing then
                Nothing

            else if key == "Enter" then
                Just Run

            else if not alt && String.contains "\n" line then
                Nothing

            else if key == "ArrowUp" then
                Just (History 1)

            else if key == "ArrowDown" then
                Just (History -1)

            else
                Nothing
        )
        (D.field "key" D.string)
        (D.field "shiftKey" D.bool)
        (D.field "altKey" D.bool)
        (D.field "isComposing" D.bool)
        |> D.andThen
            (\action ->
                case action of
                    Just msg ->
                        D.succeed ( msg, True )

                    Nothing ->
                        D.fail "Use the native editing key"
            )


view : List Group -> Model -> Html Msg
view groups model =
    let
        busy : Bool
        busy =
            Job.busy model.execution
    in
    div [ A.id "command" ]
        [ div [ A.class "row" ]
            [ select [ A.id "presets", A.value "", A.attribute "aria-label" "Load a command", On.onInput Pick, A.disabled busy ]
                -- Set the attribute even when the empty option already reports
                -- an empty value. Otherwise the browser adopts its label as
                -- its value once the text node is added.
                (option [ A.attribute "value" "", A.selected True ] [ text "Load an example…" ] :: List.map groupView groups)
            , button [ A.id "command-reset", On.onClick Reset ] [ text "Reset" ]
            ]
        , div [ A.class "entry" ]
            [ label [ A.for "arguments" ] [ text "$ core-math-wasm" ]
            , textarea [ A.id "arguments", A.rows (clamp 1 8 (List.length (String.lines model.line))), A.autocomplete False, A.attribute "autocapitalize" "off", A.spellcheck False, A.attribute "aria-label" "Command arguments", A.value model.line, On.onInput Arguments, On.preventDefaultOn "keydown" (shortcut model.line), A.disabled busy ] []
            , button [ A.class "primary", A.id "execute", On.onClick Run, A.hidden busy, A.disabled busy ] [ text "Run ↵" ]
            , button [ A.id "cancel-command", On.onClick Cancel, A.hidden (not busy) ] [ text "Cancel" ]
            ]
        , Html.Keyed.node "div" [] [ ( String.fromInt model.generation, inputs busy model.stdin ) ]
        , results model.execution
        ]


groupView : Group -> Html Msg
groupView group =
    Html.optgroup [ A.attribute "label" group.title ]
        (List.map (\( name, line ) -> option [ A.value line ] [ text name ]) group.choices)


inputs : Bool -> String -> Html Msg
inputs busy stdin =
    Html.details [ A.id "inputs" ]
        [ Html.summary [] [ text "Inputs · stdin and local files" ]
        , Html.p [ A.class "fine" ] [ text "Use - for stdin. A stdin file overrides pasted text. For --data or --secure-seed, select files and type their exact filenames. Each input can be up to 4 MiB. Use test seeds only." ]
        , div [ A.class "files" ]
            [ label [] [ text "stdin (UTF-8)", textarea [ A.id "stdin", A.rows 4, A.placeholder "3 4 + .", A.value stdin, On.onInput Stdin, A.disabled busy ] [] ]
            , div []
                [ label [] [ text "stdin file", Html.input [ A.type_ "file", A.id "stdin-file", A.disabled busy ] [] ]
                , label [] [ text "Named files", Html.input [ A.type_ "file", A.id "files", A.multiple True, A.disabled busy ] [] ]
                ]
            ]
        ]


results : State Output -> Html Msg
results state =
    case state of
        Ready ->
            streams "Ready · Press Enter to run" Nothing

        Running _ ->
            streams "Running locally…" Nothing

        Canceled ->
            streams "Canceled." Nothing

        Failed message ->
            streams message Nothing

        Done data ->
            streams ("Exit " ++ String.fromInt data.status ++ " · " ++ String.fromInt data.outSize ++ " bytes stdout · " ++ String.fromInt data.errSize ++ " bytes stderr") (Just data)


streams : String -> Maybe Output -> Html Msg
streams status output =
    div []
        [ stream "out" (Maybe.map .out output |> Maybe.withDefault "") (Maybe.map .stdout output |> Maybe.withDefault "")
        , stream "err" (Maybe.map .err output |> Maybe.withDefault "") (Maybe.map .stderr output |> Maybe.withDefault "")
        , div [ A.id "command-status", A.attribute "role" "status" ] [ text status ]
        ]


stream : String -> String -> String -> Html Msg
stream name value link =
    div
        [ A.class "stream"
        , A.id
            (if name == "err" then
                "diagnostics"

             else
                "standard"
            )
        , A.hidden (name == "err" && link == "")
        ]
        [ div [ A.class "row" ]
            [ span [ A.class "eyebrow" ] [ text ("std" ++ name) ]
            , Html.a [ A.id ("save-" ++ name), A.download ("std" ++ name ++ ".bin"), A.href link, A.hidden (link == "") ] [ text "Save bytes" ]
            ]
        , pre [ A.id ("command-std" ++ name) ]
            [ text
                (if String.length value > 65536 then
                    String.left 65536 value ++ "\n… Save bytes for the full output."

                 else
                    value
                )
            ]
        ]
